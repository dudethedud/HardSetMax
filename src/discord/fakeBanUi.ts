// The fake ban's components v2 panel: looks like a real ban, reads like a troll.
import { ButtonBuilder, ButtonStyle, type APIContainerComponent, type APIMessageTopLevelComponent, type JSONEncodable, type MessageFlags } from 'discord.js';
import { panel } from './panel.js';

/** Fixed ID so the Appeal button works after restarts. */
export const FAKE_BAN_APPEAL_ID = 'fakeban:appeal';

const BAN_RED = 0xed4245;

/** The server's numbered emojis: 1–5 for the ban details, 6–10 inside "More information". */
export const NUMBER_EMOJIS = [
  '<:first:1574159137020051639>',
  '<:second:1574159207266254878>',
  '<:third:1574159239558209597>',
  '<:fourth:1574159273657892894>',
  '<:fifth:1574159307644342282>',
  '<:sixth:1574159338040205362>',
  '<:seventh:1574159371296833566>',
  '<:eighth:1574159401713934426>',
  '<:ninth:1574159433855148052>',
  '<:tenth:1574159463622123571>',
] as const;
const n = (i: number) => NUMBER_EMOJIS[i]!;
/** Discord's Collapsible ("More information · Click to expand"). Still in preview, so discord.js has no builder: sent as raw JSON. */
export const COLLAPSIBLE_TYPE = 24;

export type FakeBanBox = { components: JSONEncodable<APIMessageTopLevelComponent>[]; flags: MessageFlags.IsComponentsV2 };

export interface FakeBan {
  targetId: string;
  targetName: string;
  avatarUrl: string;
  moderatorId: string;
  reason: string;
  caseNo: number;
  quip: string;
}

/** The "More information" dropdown: trolly made-up ban details. */
export function moreInfo(caseNo: number): object {
  return {
    type: COLLAPSIBLE_TYPE,
    items: [
      {
        label: 'More information',
        description: 'Click to expand',
        components: [
          {
            type: 10,
            content: [
              `${n(5)} **ip address:** 127.0.0.1 (logged)`,
              `${n(6)} **ban evasion detection:** enabled`,
              `${n(7)} **last seen:** touching grass (allegedly)`,
              `${n(8)} **witnesses:** literally everyone`,
              `${n(9)} **appeal window:** closed 3 seconds ago`,
              `-# report #${caseNo} has been forwarded to their mom`,
            ].join('\n'),
          },
        ],
      },
    ],
  };
}

/**
 * The ban message. `bannerName` is the file name of a banner GIF sent with it (shown on
 * top, like a real mod bot's banner); without one there's no banner.
 */
export function fakeBanPanel(b: FakeBan, { collapsible = true, bannerName = null as string | null } = {}): FakeBanBox {
  const box = panel(BAN_RED, [
    { section: `## 🔨 ${b.targetName} has been banned\n<@${b.targetId}> is gone. ${b.quip}`, thumbnail: b.avatarUrl },
    { divider: true },
    {
      text: [
        `${n(0)} **reason:** ${b.reason}`,
        `${n(1)} **moderator:** <@${b.moderatorId}>`,
        `${n(2)} **duration:** forever (and a day)`,
        `${n(3)} **aura lost:** -${(b.caseNo * 7) % 10000}`,
        `${n(4)} **case:** #${b.caseNo}`,
      ].join('\n'),
    },
    { divider: true },
    { buttons: [new ButtonBuilder().setCustomId(FAKE_BAN_APPEAL_ID).setLabel('Appeal').setEmoji('📨').setStyle(ButtonStyle.Secondary)] },
    { text: '-# appeal success rate: 0% · this action cannot be undone' },
  ]);
  const json = box.components[0]!.toJSON();
  // The dropdown goes under the ban details, before the divider and Appeal button.
  if (collapsible) json.components.splice(3, 0, moreInfo(b.caseNo) as APIContainerComponent['components'][number]);
  const container: JSONEncodable<APIMessageTopLevelComponent> = { toJSON: () => json };
  const gallery = { type: 12, items: [{ media: { url: `attachment://${bannerName}` } }] } as APIMessageTopLevelComponent;
  const banner: JSONEncodable<APIMessageTopLevelComponent> | null = bannerName ? { toJSON: () => gallery } : null;
  return { components: banner ? [banner, container] : [container], flags: box.flags };
}
