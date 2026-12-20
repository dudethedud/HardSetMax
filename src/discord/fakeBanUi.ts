// The fake ban's components v2 panel: looks like a real ban, reads like a troll.
import { ButtonBuilder, ButtonStyle, type APIContainerComponent, type JSONEncodable, type MessageFlags } from 'discord.js';
import { panel } from './panel.js';

/** Fixed ID so the Appeal button works after restarts. */
export const FAKE_BAN_APPEAL_ID = 'fakeban:appeal';

const BAN_RED = 0xed4245;
/** Discord's Collapsible ("More information · Click to expand"). Still in preview, so discord.js has no builder: sent as raw JSON. */
export const COLLAPSIBLE_TYPE = 24;

export type FakeBanBox = { components: JSONEncodable<APIContainerComponent>[]; flags: MessageFlags.IsComponentsV2 };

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
              '🖥️ **ip address:** 127.0.0.1 (logged)',
              '🛰️ **ban evasion detection:** enabled',
              '📍 **last seen:** touching grass (allegedly)',
              '👀 **witnesses:** literally everyone',
              '🗑️ **appeal window:** closed 3 seconds ago',
              `-# report #${caseNo} has been forwarded to their mom`,
            ].join('\n'),
          },
        ],
      },
    ],
  };
}

export function fakeBanPanel(b: FakeBan, { collapsible = true } = {}): FakeBanBox {
  const box = panel(BAN_RED, [
    { section: `## 🔨 ${b.targetName} has been banned\n<@${b.targetId}> is gone. ${b.quip}`, thumbnail: b.avatarUrl },
    { divider: true },
    {
      text: [
        `**📝 reason:** ${b.reason}`,
        `**👮 moderator:** <@${b.moderatorId}>`,
        `**⏳ duration:** forever (and a day)`,
        `**📉 aura lost:** -${(b.caseNo * 7) % 10000}`,
        `**🗂️ case:** #${b.caseNo}`,
      ].join('\n'),
    },
    { divider: true },
    { buttons: [new ButtonBuilder().setCustomId(FAKE_BAN_APPEAL_ID).setLabel('Appeal').setEmoji('📨').setStyle(ButtonStyle.Secondary)] },
    { text: '-# appeal success rate: 0% · this action cannot be undone' },
  ]);
  const json = box.components[0]!.toJSON();
  // The dropdown goes under the ban details, before the divider and Appeal button.
  if (collapsible) json.components.splice(3, 0, moreInfo(b.caseNo) as APIContainerComponent['components'][number]);
  return { components: [{ toJSON: () => json }], flags: box.flags };
}
