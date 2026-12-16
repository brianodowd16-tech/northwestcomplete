-- Row-level tenancy. The app connects as the owner and, for every tenant-scoped
-- request, runs `SET LOCAL ROLE round_app` plus `set_config('app.tenant_id', ...)`
-- inside a transaction (see withTenant in src/index.ts). round_app is not the
-- table owner, so these policies always apply to it.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'round_app') THEN
    CREATE ROLE round_app NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO round_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO round_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO round_app;

CREATE OR REPLACE FUNCTION current_tenant() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'programme','programme_level','venue','venue_table','staff_user','menu_category','menu_item',
    'membership','loyalty_ledger','orders','order_line','docket','subscription','audit_log',
    'venue_integration','xero_sync','agent_grant','agent_action',
    'supplier','stock_item','recipe_line','stock_movement','delivery','stock_count','purchase_order','till_import','venue_event','booking','staff_shift','tab','cash_up','day_close','cash_event','printer','print_log','event_ticket','rota_shift','staff_unavailable','venue_alert','billing_invoice','song_request','venue_device','venue_scene','control_log','partner_booking','party_package','party_booking','sponsor_lead','books_bill','books_period','bank_account','bank_line','bank_rule','books_invoice','books_journal','payroll_run','employee_pay','payslip','books_budget','spend_link','safety_point','safety_log','safety_register','training_record','job_post','job_application','staff_contract','staff_hr','leave_request','team_post','team_post_read','fix_location','fix_plan','fix_task','fix_photo','shift_offer','sop','sop_read','audit_template','audit_run','guest_feedback','review','complaint','campaign','qr_link','qr_scan','chat_channel','chat_member','chat_message','chat_reaction','staff_document','hr_signoff','function_sheet','function_read','daily_spin','room','stay','hk_task','guest_request','lost_item','marketing_plan','marketing_spend','marketing_partner','marketing_log'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_tenant()) WITH CHECK (tenant_id = current_tenant())', t);
  END LOOP;
END $$;
