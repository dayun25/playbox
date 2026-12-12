-- Run as project owner. Keep all tables outside the API schema.
begin;
do $$ begin
  if to_regclass('playbox_private.service_config') is not null then
    raise exception '已安装统一服务，请使用 docs/v2.1 增量脚本';
  end if;
end $$;
create schema if not exists playbox_private;
revoke all on schema playbox_private from public, anon, authenticated;

create table if not exists playbox_private.rooms (
  code text primary key,
  expires timestamptz default now() + interval '6 hours',
  phase text default 'waiting',
  turn int default 0,
  spy uuid,
  common_word text,
  odd_word text,
  notice text default '',
  winner text
);
create table if not exists playbox_private.seats (
  room text references playbox_private.rooms on delete cascade,
  id uuid primary key default gen_random_uuid(),
  ticket uuid default gen_random_uuid(),
  name text not null,
  joined timestamptz default clock_timestamp(),
  host boolean default false,
  alive boolean default true,
  vote uuid,
  unique(room,name)
);
-- One shared counter, independent of how many clients call the anonymous RPC.
create table if not exists playbox_private.creation_budget (
  singleton boolean primary key default true check(singleton),
  minute_start timestamptz not null,
  used int not null
);
alter table playbox_private.rooms enable row level security;
alter table playbox_private.seats enable row level security;
alter table playbox_private.creation_budget enable row level security;
revoke all on playbox_private.rooms, playbox_private.seats, playbox_private.creation_budget
  from public, anon, authenticated;

create or replace function public.play_undercover(req jsonb)
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare
  max_creates_per_minute constant int := 60;
  max_rooms constant int := 1000;
  act text;
  c text;
  nick text;
  r playbox_private.rooms%rowtype;
  me playbox_private.seats%rowtype;
  n int;
  pair text[];
  leaders uuid[];
  victim text;
  result jsonb;
begin
  if jsonb_typeof(req) is distinct from 'object' or octet_length(req::text)>2048 then
    raise exception '请求格式或大小异常';
  end if;
  act := req->>'action';
  c := req->>'code';
  if act in ('create','join') then
    nick := trim(req->>'name');
    if coalesce(length(nick),0) not between 1 and 10 then raise exception '请输入 1～10 字昵称'; end if;
  end if;
  if act = 'create' then
    -- The counter row serializes creates, including the capacity check.
    insert into playbox_private.creation_budget as b (minute_start,used)
      values(date_trunc('minute',clock_timestamp()),1)
      on conflict (singleton) do update set
        minute_start=greatest(b.minute_start,excluded.minute_start),
        used=case when b.minute_start < excluded.minute_start then 1 else b.used+1 end
      where b.minute_start < excluded.minute_start or b.used < max_creates_per_minute;
    if not found then raise exception '建房过于频繁，请稍后再试'; end if;
    delete from playbox_private.rooms where expires <= now();
    if (select count(*) from playbox_private.rooms) >= max_rooms then
      raise exception '房间数量已达上限，请稍后再试';
    end if;
    for attempt in 1..8 loop
      c := (100000 + floor(random()*900000)::int)::text;
      insert into playbox_private.rooms(code) values(c) on conflict do nothing;
      exit when found;
      if attempt = 8 then raise exception '分配房间码失败，请重试'; end if;
    end loop;
  end if;
  if act = 'read' then
    me.ticket := (req->>'ticket')::uuid;
  else
    -- Serialize membership, dealing and the last ballot for this room.
    select * into r from playbox_private.rooms where code=c and expires>now() for update;
    if not found then raise exception '房间不存在或已过期'; end if;
    select count(*) into n from playbox_private.seats where room=c;

    if act in ('create','join') then
      if r.phase <> 'waiting' then raise exception '游戏已开始，请等待下一局'; end if;
      if n >= 12 then raise exception '房间已满'; end if;
      if exists(select from playbox_private.seats where room=c and name=nick) then raise exception '昵称已被使用'; end if;
      insert into playbox_private.seats(room,name,host) values(c,nick,act='create') returning * into me;
    else
      select * into me from playbox_private.seats where room=c and ticket=(req->>'ticket')::uuid;
      if not found then raise exception '座位已失效'; end if;
      if (req->>'turn')::int is distinct from r.turn then
        raise exception '进度已更新，请刷新';
      end if;
      if act in ('start','reset','kick','close') and not me.host then raise exception '仅房主可操作'; end if;
      case act
      when 'close' then
        delete from playbox_private.rooms where code=c;
        return '{"left":true}';
      when 'kick','leave' then
        if r.phase <> 'waiting' then raise exception '请先回到等待室'; end if;
        delete from playbox_private.seats where room=c and not host and id=
          case when act='kick' then (req->>'target')::uuid else me.id end;
        if act='leave' then
          if me.host then raise exception '房主请解散房间'; end if;
          return '{"left":true}';
        end if;
      when 'reset' then
        update playbox_private.seats set alive=true,vote=null where room=c;
        update playbox_private.rooms set phase='waiting',turn=turn+1,spy=null,common_word=null,odd_word=null,
          notice='',winner=null where code=c returning * into r;
      when 'start' then
        if r.phase <> 'waiting' or n<4 then raise exception '等待室满 4 人才能开始'; end if;
        select string_to_array(item,'/') into pair from unnest(array[
          '豆浆/牛奶','饺子/馄饨','火锅/麻辣烫','雨衣/雨伞','地铁/高铁','西瓜/哈密瓜',
          '咖啡/奶茶','手套/袜子','耳机/音箱','煎饼/卷饼','相声/小品','月亮/太阳',
          '沙发/躺椅','拖鞋/凉鞋','酸奶/冰淇淋','钢琴/吉他','蜜蜂/蝴蝶','电梯/扶梯',
          '牙膏/洗面奶','橙子/橘子','电影/电视剧','围巾/领带','闹钟/手表','海豚/鲸鱼',
          '汉堡/三明治','露营/野餐','书包/行李箱','元宵节/中秋节','口红/唇膏','红包/礼物'
        ]) item order by random() limit 1;
        if random()<0.5 then pair:=array[pair[2],pair[1]]; end if;
        update playbox_private.rooms set phase='playing',turn=turn+1,common_word=pair[1],odd_word=pair[2],
          spy=(select id from playbox_private.seats where room=c order by random() limit 1)
          where code=c returning * into r;
      when 'vote' then
        if r.phase <> 'playing' or not me.alive or me.vote is not null then raise exception '当前不能投票'; end if;
        if not exists(select from playbox_private.seats where room=c and alive and id<>me.id and id=(req->>'target')::uuid)
          then raise exception '请选择其他在场玩家'; end if;
        update playbox_private.seats set vote=(req->>'target')::uuid where id=me.id returning * into me;
        if not exists(select from playbox_private.seats where room=c and alive and vote is null) then
          select array_agg(vote) into leaders from (
            select vote,rank() over(order by count(*) desc) pos from playbox_private.seats where room=c and alive group by vote
          ) tally where pos=1;
          if cardinality(leaders)=1 then
            update playbox_private.seats set alive=false where id=leaders[1] returning name into victim;
            r.notice := victim || ' 出局';
            if leaders[1]=r.spy then r.winner:='平民';
            elsif (select count(*) from playbox_private.seats where room=c and alive)<=2 then r.winner:='卧底';
            end if;
          else
            r.notice:='最高票平局，讨论后重新投票';
          end if;
          update playbox_private.seats set vote=null where room=c;
          update playbox_private.rooms set turn=turn+1,notice=r.notice,winner=r.winner,
            phase=case when r.winner is null then 'playing' else 'finished' end
            where code=c returning * into r;
        end if;
      else raise exception '未知操作';
      end case;
    end if;
  end if;

  -- Read the entire view in one snapshot. Polling does not lock the room.
  select jsonb_build_object(
    'code',c,'phase',g.phase,'turn',g.turn,'notice',g.notice,'winner',g.winner,
    'me',caller.id,'ticket',caller.ticket,
    'word',case when caller.id=g.spy then g.odd_word else g.common_word end,
    'players',(
      select jsonb_agg(jsonb_build_object(
        'id',p.id,'name',p.name,'host',p.host,'alive',p.alive,'voted',p.vote is not null,
        'word',case when g.phase='finished' then
          case when p.id=g.spy then g.odd_word else g.common_word end end,
        'spy',case when g.phase='finished' then p.id=g.spy end
      ) order by p.joined,p.id)
      from playbox_private.seats p where p.room=g.code
    )
  ) into result
  from playbox_private.rooms g
  join playbox_private.seats caller on caller.room=g.code and caller.ticket=me.ticket
  where g.code=c and g.expires>now();
  if not found then
    if not exists(select from playbox_private.rooms where code=c and expires>now()) then
      raise exception '房间不存在或已过期';
    end if;
    raise exception '座位已失效';
  end if;
  return result;
end $$;
revoke all on function public.play_undercover(jsonb) from public;
grant execute on function public.play_undercover(jsonb) to anon, authenticated;
commit;
