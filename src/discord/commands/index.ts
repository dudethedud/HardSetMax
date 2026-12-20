import { checkinsCommand } from './checkins.js';
import { coloursCommand } from './colours.js';
import { donationsCommand } from './donations.js';
import { fakebanCommand } from './fakeban.js';
import { repCommand } from './rep.js';
import type { Command } from './types.js';

export const COMMANDS: Command[] = [coloursCommand, donationsCommand, checkinsCommand, repCommand, fakebanCommand];
export const COMMANDS_BY_NAME = new Map(COMMANDS.map((c) => [c.name, c]));
