-- Enables future cleanup only. No data is removed by this script.
begin;
do $$ begin
 update playbox_private.service_config set maintenance=true where enabled and locked;
 if not found then raise exception '请先执行 03'; end if;
 if exists(select from pg_extension where extname='pg_cron') then
   begin
     perform cron.schedule('playbox_v21_maintenance','17 * * * *','select playbox_private.prune()');
   exception when others then raise warning '定时任务未注册，将由建房触发维护'; end;
 end if;
end $$;
commit;
