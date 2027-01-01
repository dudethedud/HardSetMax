import { checkinsCommand } from './checkins.js';
import { coloursCommand } from './colours.js';
import { donationsCommand } from './donations.js';
import { repCommand } from './rep.js';
import { staffcolourCommand } from './staffcolour.js';
import { staffrolesCommand } from './staffroles.js';
import { bumpCommand } from './bump.js';
import { emojiCommand } from './emoji.js';
import type { Command } from './types.js';

export const COMMANDS: Command[] = [coloursCommand, donationsCommand, checkinsCommand, repCommand, staffcolourCommand, staffrolesCommand, bumpCommand, emojiCommand];
export const COMMANDS_BY_NAME = new Map(COMMANDS.map((c) => [c.name, c]));
