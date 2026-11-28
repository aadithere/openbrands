import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';

const execFileAsync = promisify(execFile);

export interface VideoProbe {
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  bitrate: number;
  sizeBytes: number;
}

export interface VideoFinding {
  timestamp: string;
  category: string;
  severity: 'info' | 'low' | 'medium' | 'high';
  observation: string;
  recommendedChange: string;
  confidence: number;
}

function parseRate(value: string | undefined): number {
  if (!value) return 0;
  const [numerator, denominator] = value.split('/').map(Number);
  if (!denominator) return numerator || 0;
  return numerator / denominator;
}

export async function ffmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync('ffprobe', ['-version'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function probeVideo(filePath: string): Promise<VideoProbe> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
  );
  const data = JSON.parse(stdout) as {
    format?: { duration?: string; bit_rate?: string; size?: string };
    streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number; r_frame_rate?: string; avg_frame_rate?: string }>;
  };
  const video = data.streams?.find((stream) => stream.codec_type === 'video');
  const audio = data.streams?.find((stream) => stream.codec_type === 'audio');
  if (!video) throw new Error('No video stream found in this file.');
  return {
    durationSeconds: Number(data.format?.duration ?? 0),
    width: video.width ?? 0,
    height: video.height ?? 0,
    fps: parseRate(video.avg_frame_rate ?? video.r_frame_rate),
    videoCodec: video.codec_name ?? 'unknown',
    audioCodec: audio?.codec_name ?? null,
    bitrate: Number(data.format?.bit_rate ?? 0),
    sizeBytes: Number(data.format?.size ?? fs.statSync(filePath).size),
  };
}

function timestampLabel(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Deterministic FFmpeg checks. Subjective judgement (hook, story) is labelled as heuristic. */
export async function analyseVideo(filePath: string): Promise<{ probe: VideoProbe; findings: VideoFinding[] }> {
  const probe = await probeVideo(filePath);
  const findings: VideoFinding[] = [];

  const run = async (args: string[]): Promise<string> => {
    try {
      const { stderr } = await execFileAsync('ffmpeg', args, { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
      return stderr ?? '';
    } catch (error) {
      const candidate = error as { stderr?: string };
      return candidate.stderr ?? '';
    }
  };

  const blackLog = await run(['-hide_banner', '-i', filePath, '-vf', 'blackdetect=d=0.5:pix_th=0.10', '-an', '-f', 'null', '-']);
  for (const match of blackLog.matchAll(/black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)/g)) {
    findings.push({
      timestamp: timestampLabel(Number(match[1])),
      category: 'technical_defect',
      severity: Number(match[3]) > 2 ? 'high' : 'medium',
      observation: `Black frame segment of ${Number(match[3]).toFixed(1)}s starting at ${Number(match[1]).toFixed(1)}s.`,
      recommendedChange: 'Trim the black segment or replace it with an intentional transition.',
      confidence: 0.95,
    });
  }

  const audioLog = probe.audioCodec
    ? await run(['-hide_banner', '-i', filePath, '-af', 'silencedetect=noise=-40dB:d=1.2', '-vn', '-f', 'null', '-'])
    : '';
  for (const match of audioLog.matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)) {
    findings.push({
      timestamp: timestampLabel(Number(match[1])),
      category: 'audio',
      severity: 'low',
      observation: `Detected ${(Number(match[2]) - Number(match[1])).toFixed(1)}s of near-silence.`,
      recommendedChange: 'Check whether the pause is intentional; tighten it if retention matters.',
      confidence: 0.8,
    });
  }

  const aspect = probe.width && probe.height ? probe.width / probe.height : 0;
  const isVertical = aspect > 0.5 && aspect < 0.7;
  const isSquare = Math.abs(aspect - 1) < 0.05;
  if (!isVertical && !isSquare) {
    findings.push({
      timestamp: '00:00',
      category: 'platform_fit',
      severity: 'medium',
      observation: `Aspect ratio is ${aspect.toFixed(2)} (${probe.width}x${probe.height}); vertical 9:16 or 1:1 is expected for Reels/TikTok.`,
      recommendedChange: 'Re-cut or pad to 9:16 for short-form vertical platforms.',
      confidence: 0.9,
    });
  }
  if (probe.durationSeconds > 90) {
    findings.push({
      timestamp: timestampLabel(90),
      category: 'pacing',
      severity: 'low',
      observation: `Duration is ${probe.durationSeconds.toFixed(1)}s; short-form platforms favour tighter cuts.`,
      recommendedChange: 'Consider a 30-60s cut and use the remainder as follow-up content.',
      confidence: 0.6,
    });
  }
  if (!probe.audioCodec) {
    findings.push({
      timestamp: '00:00',
      category: 'audio',
      severity: 'high',
      observation: 'No audio stream detected.',
      recommendedChange: 'Add a voiceover or music bed and captions before publishing.',
      confidence: 0.99,
    });
  }
  findings.push({
    timestamp: '00:00',
    category: 'hook',
    severity: 'info',
    observation: 'Hook quality cannot be verified automatically from technical metadata alone.',
    recommendedChange: 'Review the first 1-3 seconds for a clear visual and verbal hook, then record a human decision.',
    confidence: 0.3,
  });
  return { probe, findings };
}

export function withinRoot(root: string, candidate: string): string {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(candidate);
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
    throw new Error('Path escapes the allowed project root.');
  }
  return resolved;
}
