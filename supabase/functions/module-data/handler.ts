import { authenticateRequest, type AuthVerifier } from '../_shared/auth.ts';
import { AppError, jsonResponse, rpcAppError } from '../_shared/http.ts';
import { readJsonBody } from '../_shared/input.ts';
import { authenticateStaffSession, type StaffSessionStore } from '../_shared/staff.ts';
import { objectBody, requiredString } from '../_shared/validation.ts';

export type RpcClient = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

const MODULE_DATA_MAX_BYTES = 1024 * 1024;

const CASHIER_ACTIONS = new Set([
  'crm.dashboard', 'crm.listCustomers', 'crm.saveCustomer', 'crm.listTransactions',
  'crm.recordTransaction', 'crm.listRewards', 'crm.listPointTransactions',
  'backoffice.listActivityLogs',
]);
const ADMIN_ACTIONS = new Set([
  'crm.deleteCustomer', 'crm.saveReward', 'crm.deleteReward', 'crm.adjustPoints',
  'cost.dashboard', 'cost.listIngredients', 'cost.saveIngredient', 'cost.deleteIngredient',
  'cost.adjustStock', 'cost.listInventoryLogs', 'cost.updateIngredientPrice',
  'cost.listRecipes', 'cost.saveRecipe', 'cost.promoteRecipe', 'cost.deleteRecipe',
  'cost.listMenus', 'cost.saveMenu', 'cost.deleteMenu', 'cost.listPriceHistory',
  'cost.getSettings', 'cost.saveSettings', 'cost.listCategories', 'cost.saveCategory', 'cost.deleteCategory',
  'backoffice.listUsers',
  'backoffice.saveSettings', 'backoffice.saveCategory', 'backoffice.deleteCategory', 'backoffice.reorderCategories',
  'backoffice.saveProduct', 'backoffice.deleteProduct', 'backoffice.duplicateProduct',
  'backoffice.saveModifierGroup', 'backoffice.deleteModifierGroup', 'backoffice.saveModifierOption',
  'backoffice.deleteModifierOption', 'backoffice.assignProductModifier', 'backoffice.unassignProductModifier',
  'backoffice.saveOutlet', 'backoffice.saveUser', 'backoffice.deleteUser',
  'backoffice.updateCategoryProductionTime',
]);
const ACTIONS = new Set([...CASHIER_ACTIONS, ...ADMIN_ACTIONS]);
const MUTATION_ACTIONS = new Set([
  'crm.saveCustomer', 'crm.recordTransaction', 'crm.deleteCustomer', 'crm.saveReward', 'crm.deleteReward', 'crm.adjustPoints',
  'cost.saveIngredient', 'cost.deleteIngredient', 'cost.adjustStock', 'cost.updateIngredientPrice',
  'cost.saveRecipe', 'cost.promoteRecipe', 'cost.deleteRecipe',
  'cost.saveMenu', 'cost.deleteMenu', 'cost.saveSettings', 'cost.saveCategory', 'cost.deleteCategory',
  'backoffice.saveSettings', 'backoffice.saveCategory', 'backoffice.deleteCategory', 'backoffice.reorderCategories',
  'backoffice.saveProduct', 'backoffice.deleteProduct', 'backoffice.duplicateProduct',
  'backoffice.saveModifierGroup', 'backoffice.deleteModifierGroup', 'backoffice.saveModifierOption',
  'backoffice.deleteModifierOption', 'backoffice.assignProductModifier', 'backoffice.unassignProductModifier',
  'backoffice.saveOutlet', 'backoffice.saveUser', 'backoffice.deleteUser',
  'backoffice.updateCategoryProductionTime',
]);

export function createModuleDataHandler(deps: { auth: AuthVerifier; service: RpcClient; sessions: StaffSessionStore }) {
  return async (request: Request, context: { requestId: string; cors: Record<string, string> }): Promise<Response> => {
    if (request.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED', 'Only POST is allowed', 405);
    const user = await authenticateRequest(request, deps.auth);
    const staff = await authenticateStaffSession(request, deps.sessions, user.id);
    const body = objectBody(await readJsonBody(request, MODULE_DATA_MAX_BYTES));
    const action = requiredString(body, 'action', 3, 64);
    if (!ACTIONS.has(action)) throw new AppError('ACTION_INVALID', 'Module action is not allowed', 422);
    const payload = body.payload === undefined ? {} : objectBody(body.payload);
    if (ADMIN_ACTIONS.has(action) && staff.staffRole !== 'owner' && staff.staffRole !== 'manager') {
      throw new AppError('FORBIDDEN', 'Manager access is required', 403);
    }
    if (action === 'backoffice.saveSettings'
      && payload.settings
      && Object.prototype.hasOwnProperty.call(objectBody(payload.settings), 'voidPin')
      && staff.staffRole !== 'owner') {
      throw new AppError('FORBIDDEN', 'Owner access is required to change void PIN', 403);
    }
    const idempotencyKey = request.headers.get('x-idempotency-key')?.trim() ?? '';
    if (MUTATION_ACTIONS.has(action) && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'x-idempotency-key must be a UUID for mutations', 422);
    }
    const rpcName = action === 'backoffice.listActivityLogs'
      ? 'backoffice_activity_logs'
      : action === 'backoffice.listUsers' ? 'backoffice_team_users'
      : action === 'backoffice.reorderCategories' ? 'backoffice_reorder_categories'
      : action.startsWith('cost.') ? 'cost_command'
      : action.startsWith('backoffice.') ? 'backoffice_command' : 'crm_cost_command';
    const { data, error } = await deps.service.rpc(rpcName, {
      p_tenant_id: staff.tenantId,
      p_outlet_id: staff.outletId,
      p_staff_id: staff.staffId,
      p_action: action,
      p_payload: payload,
      p_idempotency_key: idempotencyKey || null,
    });
    if (error) throw rpcAppError(error);
    return jsonResponse(data, { requestId: context.requestId });
  };
}
