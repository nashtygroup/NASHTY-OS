import { wireCommand } from '../_shared/wire-command.ts';
Deno.serve(wireCommand('settle_open_bill_command', 'p_input'));
