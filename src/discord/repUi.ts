// The repping welcome guide (docs/SPEC.md §12): a components v2 panel in the
// server's soft style, sent as a DM when someone starts repping.
import { COLOURS, panel, type Box } from './economyUi.js';

export function repGuideBox(g: { serverName: string; coloursChannelId: string | null; perks: string[] }): Box {
  const colours = g.coloursChannelId ? `head to <#${g.coloursChannelId}> and pick one from the menus ♡` : 'pick one from the colour menus in the server ♡';
  const perks = g.perks.length ? g.perks.map((p) => `✧ ${p}`).join('\n') : '✧ custom colour roles';
  return panel(COLOURS.blue, [
    { text: `## 🏷️ thank u for repping ✧˚₊\nyou're repping **${g.serverName}**, so you've unlocked some cute things ♡` },
    { divider: true },
    { text: `### 🎨 pick your colour\n${colours}` },
    { text: `### ✨ your perks\n${perks}` },
    { divider: true },
    { text: '-# keep the server tag or `.gg/femboii` in your status to keep them · if you stop repping, they come off after 10 minutes' },
  ]);
}
