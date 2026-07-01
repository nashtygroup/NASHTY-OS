import { wireCommand } from '../_shared/wire-command.ts';
Deno.serve(wireCommand('create_order_command', 'p_order', 256 * 1024));
