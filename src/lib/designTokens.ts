import type { ThemePreset } from '../types';

export function exportThemeCss(theme: ThemePreset): string {
  return `:root {\n  --canvas: ${theme.canvas};\n  --panel: ${theme.panel};\n  --panel-strong: ${theme.panelStrong};\n  --text: ${theme.text};\n  --muted: ${theme.muted};\n  --border: ${theme.border};\n  --accent: ${theme.accent};\n  --accent-soft: ${theme.accentSoft};\n  --radius: ${theme.radius};\n  --font-family: '${theme.font}', sans-serif;\n}\n`;
}

export function exportDesignMarkdown(theme: ThemePreset): string {
  return `# Design System — ${theme.name}\n\n## Direction\n${theme.description}\n\n## Theme\n- Category: ${theme.category}\n- Font: ${theme.font}\n- Radius: ${theme.radius}\n\n## Tokens\n| Token | Value |\n|---|---|\n| Canvas | \`${theme.canvas}\` |\n| Panel | \`${theme.panel}\` |\n| Panel strong | \`${theme.panelStrong}\` |\n| Text | \`${theme.text}\` |\n| Muted | \`${theme.muted}\` |\n| Border | \`${theme.border}\` |\n| Accent | \`${theme.accent}\` |\n| Accent soft | \`${theme.accentSoft}\` |\n| Shadow | \`${theme.shadow}\` |\n\n## Implementation guidance\n- Preserve readable contrast for body text and interactive states.\n- Use the accent for primary actions and meaningful status, not every decoration.\n- Apply consistent spacing, typography and component radii.\n- Adapt the token set for the project rather than copying another brand's proprietary assets.\n`;
}
