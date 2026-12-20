// The fake ban's components v2 panel: looks like a real ban, reads like a troll.
import { ButtonBuilder, ButtonStyle } from 'discord.js';
import { panel, type Box } from './panel.js';

/** Fixed ID so the Appeal button works after restarts. */
export const FAKE_BAN_APPEAL_ID = 'fakeban:appeal';

const BAN_RED = 0xed4245;

export function fakeBanPanel(b: { targetId: string; targetName: string; avatarUrl: string; moderatorId: string; reason: string; caseNo: number; quip: string }): Box {
  return panel(BAN_RED, [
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
}
