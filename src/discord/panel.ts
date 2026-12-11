// The server's soft panel style for components v2 messages (used by the repping
// welcome guide): lowercase headings with ✧˚₊, pastel accents, small print, and
// buttons or menus inside the panel.
import type { ButtonBuilder, StringSelectMenuBuilder } from 'discord.js';
import { ContainerBuilder, MessageFlags, SectionBuilder, SeparatorSpacingSize } from 'discord.js';

export type Box = { components: ContainerBuilder[]; flags: MessageFlags.IsComponentsV2 };

/** Soft pastels: the server's blue, mint, rose, butter, lilac and a cloud grey. */
export const COLOURS = { blue: 0xa8d8f0, mint: 0x8fe3c0, rose: 0xf4a7b9, butter: 0xf9d77e, lilac: 0xc9b8f5, cloud: 0xc7ccd6 } as const;

export type Part =
  | { text: string }
  | { section: string; button?: ButtonBuilder; thumbnail?: string }
  | { divider: true; big?: boolean }
  | { buttons: ButtonBuilder[] }
  | { select: StringSelectMenuBuilder };

/** A panel: an accent colour and its parts, top to bottom. */
export function panel(accent: number, parts: Part[]): Box {
  const c = new ContainerBuilder().setAccentColor(accent);
  for (const p of parts) {
    if ('text' in p) c.addTextDisplayComponents((t) => t.setContent(p.text));
    else if ('section' in p) {
      const s = new SectionBuilder().addTextDisplayComponents((t) => t.setContent(p.section));
      if (p.button) s.setButtonAccessory(p.button);
      else if (p.thumbnail) s.setThumbnailAccessory((th) => th.setURL(p.thumbnail!));
      c.addSectionComponents(s);
    } else if ('divider' in p) c.addSeparatorComponents((s) => s.setDivider(true).setSpacing(p.big ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small));
    else if ('buttons' in p) {
      if (p.buttons.length) c.addActionRowComponents((row) => row.setComponents(p.buttons));
    } else c.addActionRowComponents((row) => row.setComponents(p.select));
  }
  return { components: [c], flags: MessageFlags.IsComponentsV2 };
}
