create index if not exists audit_events_actor_auth_user_id_fk_idx on public.audit_events (actor_auth_user_id);
create index if not exists audit_events_tenant_actor_staff_fk_idx on public.audit_events (tenant_id, actor_staff_id);
create index if not exists audit_events_tenant_outlet_fk_idx on public.audit_events (tenant_id, outlet_id);

create index if not exists auth_security_config_tenant_fk_idx on public.auth_security_config (tenant_id);
create index if not exists categories_tenant_fk_idx on public.categories (tenant_id);
create index if not exists command_idempotency_tenant_outlet_fk_idx on public.command_idempotency (tenant_id, outlet_id);
create index if not exists cost_ingredients_tenant_fk_idx on public.cost_ingredients (tenant_id);
create index if not exists cost_price_history_tenant_ingredient_fk_idx on public.cost_price_history (tenant_id, ingredient_id);
create index if not exists cost_recipes_tenant_fk_idx on public.cost_recipes (tenant_id);
create index if not exists crm_customers_tenant_fk_idx on public.crm_customers (tenant_id);
create index if not exists crm_point_transactions_tenant_customer_fk_idx on public.crm_point_transactions (tenant_id, customer_id);
create index if not exists crm_point_transactions_tenant_reward_fk_idx on public.crm_point_transactions (tenant_id, reward_id);
create index if not exists crm_reviews_tenant_customer_fk_idx on public.crm_reviews (tenant_id, customer_id);
create index if not exists crm_rewards_tenant_fk_idx on public.crm_rewards (tenant_id);
create index if not exists crm_transactions_tenant_customer_fk_idx on public.crm_transactions (tenant_id, customer_id);
create index if not exists crm_transactions_tenant_order_fk_idx on public.crm_transactions (tenant_id, order_id);

create index if not exists manager_approvals_tenant_manager_staff_fk_idx on public.manager_approvals (tenant_id, manager_staff_id);
create index if not exists manager_approvals_tenant_outlet_order_fk_idx on public.manager_approvals (tenant_id, outlet_id, order_id);
create index if not exists manager_approvals_tenant_outlet_staff_session_fk_idx on public.manager_approvals (tenant_id, outlet_id, staff_session_id);
create index if not exists manager_approvals_tenant_outlet_terminal_fk_idx on public.manager_approvals (tenant_id, outlet_id, terminal_id);

create index if not exists members_tenant_fk_idx on public.members (tenant_id);
create index if not exists modifier_groups_tenant_fk_idx on public.modifier_groups (tenant_id);
create index if not exists modifier_options_tenant_group_fk_idx on public.modifier_options (tenant_id, group_id);
create index if not exists order_item_modifiers_tenant_group_fk_idx on public.order_item_modifiers (tenant_id, modifier_group_id);
create index if not exists order_item_modifiers_tenant_option_fk_idx on public.order_item_modifiers (tenant_id, modifier_option_id);
create index if not exists order_item_modifiers_tenant_order_item_fk_idx on public.order_item_modifiers (tenant_id, order_item_id);
create index if not exists order_items_tenant_product_fk_idx on public.order_items (tenant_id, product_id);
create index if not exists orders_tenant_member_fk_idx on public.orders (tenant_id, member_id);
create index if not exists orders_tenant_outlet_fk_idx on public.orders (tenant_id, outlet_id);
create index if not exists orders_tenant_shift_fk_idx on public.orders (tenant_id, shift_id);
create index if not exists orders_tenant_staff_fk_idx on public.orders (tenant_id, staff_id);
create index if not exists outlets_tenant_fk_idx on public.outlets (tenant_id);

create index if not exists point_transactions_tenant_actor_staff_fk_idx on public.point_transactions (tenant_id, actor_staff_id);
create index if not exists point_transactions_tenant_member_fk_idx on public.point_transactions (tenant_id, member_id);
create index if not exists point_transactions_tenant_outlet_fk_idx on public.point_transactions (tenant_id, outlet_id);
create index if not exists point_transactions_tenant_outlet_order_fk_idx on public.point_transactions (tenant_id, outlet_id, order_id);
create index if not exists product_modifiers_tenant_group_fk_idx on public.product_modifiers (tenant_id, modifier_group_id);
create index if not exists product_modifiers_tenant_product_fk_idx on public.product_modifiers (tenant_id, product_id);
create index if not exists products_tenant_category_fk_idx on public.products (tenant_id, category_id);

create index if not exists refund_items_tenant_order_item_fk_idx on public.refund_items (tenant_id, order_item_id);
create index if not exists refund_items_tenant_product_fk_idx on public.refund_items (tenant_id, product_id);
create index if not exists refund_items_tenant_refund_fk_idx on public.refund_items (tenant_id, refund_id);
create index if not exists refund_payments_tenant_payment_fk_idx on public.refund_payments (tenant_id, payment_id);
create index if not exists refund_payments_tenant_refund_fk_idx on public.refund_payments (tenant_id, refund_id);
create index if not exists refunds_tenant_approval_fk_idx on public.refunds (tenant_id, approval_id);
create index if not exists refunds_tenant_approved_by_staff_fk_idx on public.refunds (tenant_id, approved_by_staff_id);
create index if not exists refunds_tenant_outlet_fk_idx on public.refunds (tenant_id, outlet_id);
create index if not exists refunds_tenant_outlet_order_fk_idx on public.refunds (tenant_id, outlet_id, order_id);
create index if not exists refunds_tenant_requested_by_staff_fk_idx on public.refunds (tenant_id, requested_by_staff_id);

create index if not exists settings_tenant_outlet_fk_idx on public.settings (tenant_id, outlet_id);
create index if not exists shift_reports_tenant_outlet_fk_idx on public.shift_reports (tenant_id, outlet_id);
create index if not exists shift_reports_tenant_shift_fk_idx on public.shift_reports (tenant_id, shift_id);
create index if not exists shift_reports_tenant_staff_fk_idx on public.shift_reports (tenant_id, staff_id);
create index if not exists shifts_tenant_outlet_fk_idx on public.shifts (tenant_id, outlet_id);
create index if not exists shifts_tenant_staff_fk_idx on public.shifts (tenant_id, staff_id);

create index if not exists staff_login_attempts_tenant_outlet_terminal_fk_idx on public.staff_login_attempts (tenant_id, outlet_id, terminal_id);
create index if not exists staff_login_attempts_tenant_staff_fk_idx on public.staff_login_attempts (tenant_id, staff_id);
create index if not exists staff_login_state_tenant_staff_fk_idx on public.staff_login_state (tenant_id, staff_id);
create index if not exists staff_profiles_auth_user_fk_idx on public.staff_profiles (auth_user_id);
create index if not exists staff_profiles_tenant_outlet_fk_idx on public.staff_profiles (tenant_id, outlet_id);
create index if not exists staff_sessions_tenant_outlet_terminal_fk_idx on public.staff_sessions (tenant_id, outlet_id, terminal_id);
create index if not exists staff_sessions_tenant_staff_fk_idx on public.staff_sessions (tenant_id, staff_id);

create index if not exists stock_movements_tenant_actor_staff_fk_idx on public.stock_movements (tenant_id, actor_staff_id);
create index if not exists stock_movements_tenant_order_item_fk_idx on public.stock_movements (tenant_id, order_item_id);
create index if not exists stock_movements_tenant_outlet_fk_idx on public.stock_movements (tenant_id, outlet_id);
create index if not exists stock_movements_tenant_product_fk_idx on public.stock_movements (tenant_id, product_id);
create index if not exists terminal_devices_auth_user_fk_idx on public.terminal_devices (auth_user_id);
create index if not exists terminal_devices_tenant_outlet_fk_idx on public.terminal_devices (tenant_id, outlet_id);
