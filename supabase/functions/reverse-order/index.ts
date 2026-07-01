import { wireCommand } from '../_shared/wire-command.ts';
Deno.serve(wireCommand('reverse_order_command', 'p_action', 128 * 1024));
