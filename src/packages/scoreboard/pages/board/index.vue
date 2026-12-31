<template>
  <view v-if="invitation" class="board-page">
    <ProfileSheet :invite-code="invitation.code" :from-room="invitation.from?.code" @saved="acceptInvite" @close="cancelInvite" />
  </view>
  <view v-else class="board-page">
    <!-- 顶部栏 -->
    <view class="top-bar">
      <view class="top-left">
        <view role="button" tabindex="0" class="icon-btn" aria-label="返回" hover-class="ink-btn-hover" @tap="onBack">←</view>
        <view class="title-col">
          <text class="board-title">{{ session?.title || '计分板' }}</text>
          <view role="button" tabindex="0" class="sync-badge" @tap="openRoomModal">
            <view class="sync-dot" :class="`st-${store.syncState}`"></view>
            <text class="sync-txt">{{ syncBadgeText }}</text>
          </view>
        </view>
      </view>
      <view class="top-right">
        <view role="button" tabindex="0"
          class="sync-now-btn"
          hover-class="ink-btn-hover"
          @tap="openManageModal"
        >
          管理
        </view>
        <view role="button" tabindex="0"
          v-if="session && session.syncMode !== 'local' && session.roomCode"
          class="sync-now-btn"
          hover-class="ink-btn-hover"
          @tap="onManualSync"
        >
          {{ store.manualSyncing ? '刷新中' : '刷新' }}
        </view>
        <view role="button" tabindex="0" v-if="standings.length === 2 && !session?.archived" class="vs-btn" hover-class="ink-btn-hover" @tap="onOpenVersus">
          横屏
        </view>
      </view>
    </view>

    <!-- 中部可滚动对手区（顶栏与底部自己底栏固定，仅中间牌桌内部滚动） -->
    <view v-if="store.saveFailed || pendingCount || session?.metaDirty" class="pending-strip" aria-live="polite">
      <view v-if="store.saveFailed">本地保存失败，请勿关闭页面。{{ store.syncError }}</view>
      <view role="button" tabindex="0" v-else-if="conflict" @tap="reviewConflict">同号流水内容不同 · 暂勿结算 <text class="retry">核对两笔</text></view>
      <block v-else>
        <text>{{ pendingCount ? pendingCount + ' 笔记分待同步' : '房间资料待同步' }}</text>
        <text v-if="store.syncError"> · {{ store.syncError }}</text>
        <text role="button" tabindex="0" class="retry" @tap="onManualSync">{{ store.manualSyncing ? '核对中…' : '立即同步' }}</text>
      </block>
    </view>
    <scroll-view v-if="session?.archived" class="board-scroll" scroll-y>
      <view class="ink-box archive-card">
        <view class="sheet-title">已归档 · 记分暂停</view>
        <view v-if="pendingCount || session.metaDirty" class="room-tip">包含本机尚未同步的记录，房主恢复后才能补传，暂勿按此结算。</view>
        <view v-for="s in sortedStandings" :key="s.player.id" class="rank-row">
          <text>{{ s.rank }}　{{ s.player.name }}</text><text>{{ formatScoreNumber(s.score) }}</text>
        </view>
        <view role="button" tabindex="0" class="ink-btn rename-btn" @tap="showHistory = true">查看流水</view>
        <view role="button" tabindex="0" v-if="!pendingCount && !session.metaDirty" class="ink-btn ink-btn-yellow rename-btn" @tap="showSettle = true">查看结算</view>
        <view role="button" tabindex="0" v-if="canArchive" class="ink-btn rename-btn" @tap="toggleArchive">恢复记分</view>
      </view>
    </scroll-view>
    <scroll-view v-else class="board-scroll" scroll-y enhanced :show-scrollbar="false">
      <view class="board-scroll-inner">
        <!-- 情况 1：房间里暂时只有自己，等待好友加入 -->
        <view v-if="opponentStandings.length === 0" class="empty-table-card">
      <image class="empty-table-art" src="/static/score-penguin.svg" mode="aspectFit" aria-hidden="true" />
      <text class="empty-table-title">{{ store.currentRoom ? '房间已就绪，等待好友落座' : '添加玩家，开始本地记分' }}</text>
      <text v-if="session && session.roomCode" class="empty-table-code tabular-nums">
        房间号 {{ session.roomCode }}
      </text>
      <view class="empty-table-actions">
        <!-- #ifdef MP-WEIXIN -->
        <button
          v-if="session && session.syncMode !== 'local'"
          class="ink-btn empty-act-invite"
          hover-class="ink-btn-hover"
          open-type="share"
        >
          微信邀请好友加入
        </button>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <view role="button" tabindex="0"
          v-if="session && session.syncMode !== 'local'"
          class="ink-btn empty-act-invite"
          hover-class="ink-btn-hover"
          @tap="onWebShareInvite"
        >
          邀请好友进房
        </view>
        <!-- #endif -->
        <view role="button" tabindex="0" class="ink-btn empty-act-add" hover-class="ink-btn-hover" @tap="openManageModal">
          ＋ 手动添加玩家
        </view>
      </view>
    </view>

    <!-- 情况 2：1 位对手（2 人对决，对手大卡居中，自己固定在底部） -->
    <view v-else-if="opponentStandings.length === 1" class="duel-wrap">
      <view
        v-for="item in opponentStandings"
        :key="item.player.id"
        class="duel-card"
        :style="{ backgroundColor: item.player.color }"
      >
        <view role="button" tabindex="0" class="duel-head" @tap="openPlayerModal(item.player.id)">
          <view class="duel-name-row">
            <image
              v-if="item.player.avatarUrl"
              class="duel-avatar"
              :src="item.player.avatarUrl"
              mode="aspectFill"
            />
            <text v-if="item.isLeader" class="crown">领先</text>
            <text class="duel-name">{{ item.player.name }}</text>
          </view>
          <text class="duel-edit">玩家详情</text>
        </view>

        <view role="button" tabindex="0" class="duel-score-row" @tap="openPlayerModal(item.player.id)">
          <text class="duel-score tabular-nums">
            {{ formatScoreNumber(item.score) }}
          </text>
        </view>

        <view class="give-caption">给对方加分，自己扣同样的分</view>
        <view class="duel-steps">
          <view role="button" tabindex="0"
            v-for="step in quickSteps"
            :key="`p_${step}`"
            class="step-pill step-pill-plus"
            hover-class="ink-btn-hover"
            @tap="onGiveScore(item.player.id, step)"
          >
            给 {{ step }} 分
          </view>
        </view>
      </view>

      <view class="duel-add-row">
        <!-- #ifdef MP-WEIXIN -->
        <button
          v-if="session && session.syncMode !== 'local'"
          class="duel-mini-btn duel-mini-invite"
          hover-class="ink-btn-hover"
          open-type="share"
        >
          邀请更多好友
        </button>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <view role="button" tabindex="0"
          v-if="session && session.syncMode !== 'local'"
          class="duel-mini-btn duel-mini-invite"
          hover-class="ink-btn-hover"
          @tap="onWebShareInvite"
        >
          邀请更多好友
        </view>
        <!-- #endif -->
        <view role="button" tabindex="0" class="duel-mini-btn" hover-class="ink-btn-hover" @tap="openManageModal">
          ＋ 添加玩家
        </view>
      </view>
    </view>

    <!-- 情况 3：2 位及以上对手（整齐统一的 2 列给分卡片网格） -->
    <view v-else class="multi-grid">
      <view
        v-for="item in opponentStandings"
        :key="item.player.id"
        class="ink-box player-card"
      >
        <view class="p-bar" :style="{ backgroundColor: item.player.color }"></view>
        <view role="button" tabindex="0" class="p-body" @tap="openPlayerModal(item.player.id)">
          <view class="p-head">
            <view class="p-name-wrap">
              <image
                v-if="item.player.avatarUrl"
                class="p-avatar"
                :src="item.player.avatarUrl"
                mode="aspectFill"
              />
              <text v-if="item.isLeader" class="crown-sm">领先</text>
              <text class="p-name">{{ item.player.name }}</text>
            </view>
            <text
              v-if="session && session.initialScore !== 0"
              class="p-delta tabular-nums"
              :class="item.deltaFromInitial > 0 ? 'pos' : item.deltaFromInitial < 0 ? 'neg' : ''"
            >
              {{ formatSignedScore(item.deltaFromInitial) }}
            </text>
          </view>
          <text class="p-score tabular-nums">{{ formatScoreNumber(item.score) }}</text>
        </view>
        <view class="p-quick">
          <view role="button" tabindex="0"
            class="pq-btn pq-plus-only" :aria-label="'给' + item.player.name + firstStep + '分'"
            hover-class="ink-btn-hover"
            @tap="onGiveScore(item.player.id, firstStep)"
          >
            给 {{ firstStep }} 分
          </view>
        </view>
      </view>

      <!-- 快捷加人 / 邀请好友卡 -->
      <view class="add-player-card">
        <!-- #ifdef MP-WEIXIN -->
        <button
          v-if="session && session.syncMode !== 'local'"
          class="add-card-btn add-card-invite"
          hover-class="ink-btn-hover"
          open-type="share"
        >
          微信邀请好友加入
        </button>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <view role="button" tabindex="0"
          v-if="session && session.syncMode !== 'local'"
          class="add-card-btn add-card-invite"
          hover-class="ink-btn-hover"
          @tap="onWebShareInvite"
        >
          邀请好友进房
        </view>
        <!-- #endif -->
        <view role="button" tabindex="0"
          class="add-card-btn"
          hover-class="ink-btn-hover"
          @tap="openManageModal"
        >
          ＋ 手动添加玩家
        </view>
      </view>
    </view>
      </view>
    </scroll-view>

    <!-- 底部专属「我的战绩 + 流水」固定底栏 -->
    <view v-if="!session?.archived" class="dock-bar">
      <view class="self-dock-inner">
        <view role="button" tabindex="0" class="self-dock-left" hover-class="ink-btn-hover" @tap="openWechatClaimModal">
          <view
            class="self-dock-avatar-wrap"
            :style="{ backgroundColor: myStanding?.player.color || '#FFD233' }"
          >
            <image
              v-if="myStanding?.player.avatarUrl || appStore.avatarUrl"
              class="self-dock-avatar"
              :src="myStanding?.player.avatarUrl || appStore.avatarUrl"
              mode="aspectFill"
            />
            <text v-else class="self-dock-avatar-fallback">👤</text>
          </view>
          <view class="self-dock-meta">
            <view class="self-dock-name-row">
              <text v-if="myStanding?.isLeader" class="self-dock-crown">领先</text>
              <text class="self-dock-name">
                {{ myStanding?.player.name || appStore.nickname || '设置名片' }}
              </text>
              <text class="self-tag-sm">我</text>
            </view>
            <text class="self-dock-sub">
              {{ myStanding ? `第 ${myStanding.rank} 名 · 编辑名片` : '设置昵称头像' }}
            </text>
          </view>
        </view>

        <view class="self-dock-right">
          <text
            v-if="myStanding"
            class="self-dock-score tabular-nums"
            :class="myStanding.score > 0 ? 'pos' : myStanding.score < 0 ? 'neg' : ''"
          >
            {{ myStanding.score > 0 ? `+${formatScoreNumber(myStanding.score)}` : formatScoreNumber(myStanding.score) }}
          </text>
          <view role="button" tabindex="0" class="dock-history-btn" hover-class="ink-btn-hover" @tap="showHistory = true">
            <text class="dock-history-txt">流水</text>
            <text class="dock-history-count tabular-nums">
              {{ board?.activeEventCount ?? 0 }}
            </text>
          </view>
        </view>
      </view>
    </view>

    <!-- 弹窗 1：单人精准加分 / 微信头像昵称绑定 -->
    <view v-if="activePlayer" class="modal-mask" @tap="activePlayerId = ''">
      <view role="dialog" aria-modal="true" aria-label="玩家详情" class="ink-box sheet-card" @tap.stop>
        <view class="sheet-head">
          <view class="sheet-title-row">
            <button
              :disabled="!store.canManage && activePlayerId !== myPlayerId"
              class="sheet-avatar-btn" aria-label="玩家头像"
              open-type="chooseAvatar"
              @chooseavatar="onChooseActivePlayerAvatar"
            >
              <image
                v-if="activePlayer.avatarUrl"
                class="sheet-avatar-img"
                :src="activePlayer.avatarUrl"
                mode="aspectFill"
              />
              <view
                v-else
                class="sheet-avatar-dot"
                :style="{ backgroundColor: activePlayer.color }"
              >
                👤
              </view>
            </button>
            <text class="sheet-title">{{ activePlayer.name }}</text>
            <text class="sheet-cur tabular-nums">
              当前 {{ formatScoreNumber(board?.scoreMap[activePlayer.id] ?? 0) }}
            </text>
          </view>
          <view role="button" tabindex="0" class="close-x" aria-label="关闭" @tap="activePlayerId = ''">✕</view>
        </view>

        <block v-if="activePlayer.id !== myPlayerId">
          <view class="step-grid">
            <view role="button" tabindex="0"
              v-for="s in quickSteps"
              :key="`pp_${s}`"
              class="ink-btn step-item step-pos"
              hover-class="ink-btn-hover"
              @tap="onPlayerQuickGive(s)"
            >
              给 {{ s }} 分
            </view>
          </view>

          <view class="custom-delta-row">
            <input
              v-model="customDeltaInput"
              class="delta-input"
              type="digit"
              aria-label="给对方的分数" placeholder="给对方的分数"
            />
            <view role="button" tabindex="0" class="ink-btn ink-btn-primary delta-act-wide" hover-class="ink-btn-hover" @tap="onSubmitCustomGive">
              给分
            </view>
          </view>
        </block>

        <view v-if="store.canManage || activePlayerId === myPlayerId" class="rename-row">
          <input
            v-model="renameInput"
            class="rename-input"
            type="nickname"
            aria-label="玩家昵称" placeholder="玩家昵称"
            :maxlength="NICKNAME_LIMIT"
            @blur="onRenameBlur"
            @change="onRenameBlur"
          />
          <view role="button" tabindex="0" class="ink-btn rename-btn" hover-class="ink-btn-hover" @tap="onConfirmRename">保存</view>
        </view>
      </view>
    </view>

    <!-- 弹窗 2：玩家间划账（零和记一笔 — 麻将/扑克神器） -->
    <view v-if="showTransfer" class="modal-mask" @tap="showTransfer = false">
      <view role="dialog" aria-modal="true" aria-label="划账记分" class="ink-box sheet-card" @tap.stop>
        <view class="sheet-head">
          <text class="sheet-title">划账记一笔（谁给谁）</text>
          <view role="button" tabindex="0" class="close-x" aria-label="关闭" @tap="showTransfer = false">✕</view>
        </view>

        <view class="tf-section">
          <view class="tf-label-row">
            <text class="tf-label">1. 谁赢了（得分人）</text>
          </view>
          <view class="tf-chips">
            <view role="button" tabindex="0"
              v-for="s in standings"
              :key="`to_${s.player.id}`"
              class="tf-chip"
              :class="{ 'tf-chip-win': transferTo === s.player.id }"
              @tap="onPickTransferTo(s.player.id)"
            >
              {{ s.player.name }}
            </view>
          </view>
        </view>

        <view class="tf-section">
          <view class="tf-label-row">
            <text class="tf-label">2. 谁给分（可多选，如 3 家给 1 家）</text>
            <text role="button" tabindex="0" v-if="transferTo" class="tf-all" @tap="onSelectAllOthers">其余全选</text>
          </view>
          <view class="tf-chips">
            <view role="button" tabindex="0"
              v-for="s in standings"
              :key="`from_${s.player.id}`"
              class="tf-chip"
              :class="{
                'tf-chip-pay': transferFroms.includes(s.player.id),
                'tf-chip-disabled': transferTo === s.player.id
              }"
              @tap="onToggleTransferFrom(s.player.id)"
            >
              {{ s.player.name }}
            </view>
          </view>
        </view>

        <view class="tf-section">
          <text class="tf-label">3. 每位付分人给多少分</text>
          <view class="tf-quick-row">
            <view role="button" tabindex="0"
              v-for="val in transferQuickValues"
              :key="val"
              class="tf-num-chip"
              :class="{ 'tf-num-on': transferAmount === String(val) }"
              @tap="transferAmount = String(val)"
            >
              {{ val }}
            </view>
          </view>
          <input
            v-model="transferAmount"
            class="delta-input"
            type="digit"
            aria-label="任意分值" placeholder="或直接输入任意分值"
          />
          <input
            v-model="transferNote"
            class="note-input"
            aria-label="备注" placeholder="备注（可选，如：自摸 / 清一色 / 犯规）"
            :maxlength="16"
          />
        </view>

        <view class="tf-preview" v-if="transferPreviewText">
          {{ transferPreviewText }}
        </view>

        <view role="button" tabindex="0" class="ink-btn ink-btn-primary tf-submit" hover-class="ink-btn-hover" @tap="onSubmitTransfer">
          确认记账
        </view>
      </view>
    </view>

    <!-- 记分流水与同步状态 -->
    <view v-if="showHistory" class="modal-mask" @tap="showHistory = false">
      <view role="dialog" aria-modal="true" aria-label="记分流水" class="ink-box sheet-card history-card" @tap.stop>
        <view class="sheet-head">
          <text class="sheet-title">记分流水（{{ board?.activeEventCount || 0 }} 笔）</text>
          <view role="button" tabindex="0" class="close-x" aria-label="关闭" @tap="showHistory = false">✕</view>
        </view>
        <view v-if="!board || board.history.length === 0" class="empty-tip">还没有记分流水</view>
        <scroll-view v-else class="hist-scroll" scroll-y>
          <view
            v-for="row in board.history"
            :key="row.event.id"
            class="log-row"
            :class="{ 'log-undone': row.isUndone }"
          >
            <view class="log-left">
              <text class="log-text">{{ row.summary }}</text>
              <text class="log-sub">
                {{ formatClock(row.event.createdAt) }} · {{ row.event.actor }}
                {{ session?.syncMode === 'cloud' ? (pendingIds.has(row.event.id) ? ' · 待确认' : ' · 已同步') : '' }}
                {{ row.isUndone ? ' · 已撤销' : '' }}
              </text>
            </view>
            <view role="button" tabindex="0" v-if="row.canUndo && !session?.archived && !conflict && store.canManage"
              class="ink-btn log-undo" @tap="onUndoSpecific(row.event.id)">撤销</view>
          </view>
        </scroll-view>
      </view>
    </view>

    <!-- 弹窗 4：战绩结账单（最少转账方案 + 微信分享） -->
    <view v-if="showSettle" class="modal-mask" @tap="showSettle = false">
      <view role="dialog" aria-modal="true" aria-label="本局结账单" class="ink-box sheet-card sheet-tall" @tap.stop>
        <view class="sheet-head">
          <text class="sheet-title">本局结账单</text>
          <view role="button" tabindex="0" class="close-x" aria-label="关闭" @tap="showSettle = false">✕</view>
        </view>

        <scroll-view class="hist-scroll" scroll-y>
          <view class="settle-block">
            <text class="settle-h">最终排名</text>
            <view
              v-for="item in sortedStandings"
              :key="item.player.id"
              class="rank-row"
            >
              <view class="rank-left">
                <text class="rank-num">#{{ item.rank }}</text>
                <image
                  v-if="item.player.avatarUrl"
                  class="rank-avatar"
                  :src="item.player.avatarUrl"
                  mode="aspectFill"
                />
                <view v-else class="color-dot" :style="{ backgroundColor: item.player.color }"></view>
                <text class="rank-name">{{ item.player.name }}</text>
              </view>
              <view class="rank-right tabular-nums">
                <text class="rank-score">{{ formatScoreNumber(item.score) }}</text>
                <text
                  class="rank-net"
                  :class="item.deltaFromInitial > 0 ? 'pos' : item.deltaFromInitial < 0 ? 'neg' : ''"
                >
                  ({{ formatSignedScore(item.deltaFromInitial) }})
                </text>
              </view>
            </view>
          </view>

          <view class="settle-block">
            <view class="settle-head-row">
              <text class="settle-h">建议结算顺序</text>
              <text v-if="!board?.isZeroSum" class="warn-tag">非零和局仅供参考</text>
            </view>
            <view v-if="!board || board.settlement.length === 0" class="empty-tip">
              大家平分秋色，无需互相转账！
            </view>
            <view v-else class="transfer-list">
              <view
                v-for="(tr, i) in board.settlement"
                :key="i"
                class="tr-row"
              >
                <text class="tr-from">{{ tr.fromName }}</text>
                <text class="tr-arrow">给</text>
                <text class="tr-to">{{ tr.toName }}</text>
                <text class="tr-amt tabular-nums">{{ formatScoreNumber(tr.amount) }}</text>
              </view>
            </view>
          </view>
        </scroll-view>

        <view class="settle-actions">
          <!-- #ifdef MP-WEIXIN -->
          <button class="ink-btn ink-btn-yellow share-btn" hover-class="ink-btn-hover" open-type="share">
            转发账单到微信群
          </button>
          <!-- #endif -->
          <!-- #ifndef MP-WEIXIN -->
          <view role="button" tabindex="0" class="ink-btn ink-btn-yellow share-btn" hover-class="ink-btn-hover" @tap="onWebShareBill">
            分享账单给好友
          </view>
          <!-- #endif -->
          <view role="button" tabindex="0" v-if="!session?.archived" class="ink-btn ink-btn-danger reset-btn" hover-class="ink-btn-hover" @tap="onConfirmReset">
            清零开新局
          </view>
        </view>
      </view>
    </view>

    <!-- 弹窗 5：联机房间与分享（支持局域网 UDP 实时 + 跨网支付宝云/MemFire） -->
    <view v-if="showRoomModal" class="modal-mask" @tap="showRoomModal = false">
      <view role="dialog" aria-modal="true" aria-label="房间信息" class="ink-box sheet-card" @tap.stop>
        <view class="sheet-head">
          <text class="sheet-title">
            {{ !store.currentRoom ? '本地账本' : session?.syncMode === 'lan' ? '局域网房间' : '多人联机房间' }}
          </text>
          <view role="button" tabindex="0" class="close-x" aria-label="关闭" @tap="showRoomModal = false">✕</view>
        </view>

        <!-- 局域网实时房 -->
        <block v-if="session?.syncMode === 'lan' && session?.roomCode">
          <view class="room-code-box">
            <text class="rc-label">局域网房间号（同 Wi-Fi / 热点自动发现，也可输码进房）</text>
            <text class="rc-val tabular-nums">{{ session.roomCode }}</text>
            <text class="rc-state">当前状态：{{ syncBadgeText }}</text>
          </view>
          <text class="room-tip">
            提示：请让同桌好友连在同一个 Wi-Fi（或连你开的手机热点），对方打开「全能计分板」大厅会自动搜到本房间并一键加入。
          </text>
          <view class="room-btns">
            <view role="button" tabindex="0" class="ink-btn room-btn" hover-class="ink-btn-hover" @tap="onCopyRoomCode">复制房间号</view>
            <view role="button" tabindex="0" class="ink-btn room-btn-lan" hover-class="ink-btn-hover" @tap="onManualSync">同步一下</view>
            <!-- #ifdef MP-WEIXIN -->
            <button class="ink-btn ink-btn-yellow room-btn" hover-class="ink-btn-hover" open-type="share">
              转发邀请
            </button>
            <!-- #endif -->
            <!-- #ifndef MP-WEIXIN -->
            <view role="button" tabindex="0" class="ink-btn ink-btn-yellow room-btn" hover-class="ink-btn-hover" @tap="onWebShareInvite">
              分享链接
            </view>
            <!-- #endif -->
          </view>
          <view role="button" tabindex="0"
            v-if="store.isCloudConfigured"
            class="switch-mode-link"
            @tap="onUpgradeToCloud"
          >
            有人不在同一 Wi-Fi？点此升级为跨网云房间 →
          </view>
        </block>

        <!-- 联机房间 -->
        <block v-else-if="session?.syncMode === 'cloud' && session?.roomCode">
          <view class="room-code-box">
            <!-- #ifdef H5 -->
            <text class="rc-label">多人实时房间号（发给同桌，点链接直接加入）</text>
            <!-- #endif -->
            <!-- #ifndef H5 -->
            <text class="rc-label">跨网房间号（4G/5G 通用 · {{ store.cloudProviderLabel }}）</text>
            <!-- #endif -->
            <text class="rc-val tabular-nums">{{ session.roomCode }}</text>
            <text class="rc-state">当前状态：{{ syncBadgeText }}</text>
          </view>
          <view class="room-btns">
            <view role="button" tabindex="0" class="ink-btn room-btn" hover-class="ink-btn-hover" @tap="onCopyRoomCode">复制房间号</view>
            <view role="button" tabindex="0" class="ink-btn room-btn-lan" hover-class="ink-btn-hover" @tap="onManualSync">
              {{ store.manualSyncing ? '同步中…' : '立即同步' }}
            </view>
            <!-- #ifdef MP-WEIXIN -->
            <button class="ink-btn ink-btn-yellow room-btn" hover-class="ink-btn-hover" open-type="share">
              转发邀请
            </button>
            <!-- #endif -->
            <!-- #ifndef MP-WEIXIN -->
            <view role="button" tabindex="0" class="ink-btn ink-btn-yellow room-btn" hover-class="ink-btn-hover" @tap="onWebShareInvite">
              分享链接
            </view>
            <!-- #endif -->
          </view>
        </block>

        <block v-else>
          <text class="room-tip">本地账本只保存在这台设备上。分享的是当前副本，之后的记分不会互相同步。</text>
          <!-- #ifdef MP-WEIXIN -->
          <button class="ink-btn ink-btn-yellow room-btn" open-type="share">分享账本副本</button>
          <!-- #endif -->
          <!-- #ifndef MP-WEIXIN -->
          <view role="button" tabindex="0" class="ink-btn ink-btn-yellow room-btn" @tap="onWebShareInvite">分享账本副本</view>
          <!-- #endif -->
        </block>
      </view>
    </view>

    <!-- 弹窗 6：玩家管理 / 加人 / 改步长 -->
    <view v-if="showManage" class="modal-mask" @tap="showManage = false">
      <view role="dialog" aria-modal="true" aria-label="对局管理" class="ink-box sheet-card" @tap.stop>
        <view class="sheet-head">
          <text class="sheet-title">对局管理</text>
          <view role="button" tabindex="0" class="close-x" aria-label="关闭" @tap="showManage = false">✕</view>
        </view>
        <view role="button" tabindex="0" v-if="store.currentRoom" class="ink-btn rename-btn" @tap="exitRoom">
          退出当前房间 · 保留账本
        </view>

        <view role="button" tabindex="0" v-if="canArchive" class="ink-btn rename-btn" @tap="toggleArchive">
          {{ session?.archived ? '恢复记分' : '结束记分并归档' }}
        </view>
        <view v-if="!store.canManage && store.management && !store.management.host" class="tf-section">
          <text class="room-tip">可共同记分，房间设置由房主管理。需要恢复旧房间管理权时，可将席位编号交给管理员。</text>
          <view role="button" tabindex="0" class="ink-btn rename-btn" @tap="copyAccessId">复制席位编号</view>
        </view>
        <view v-if="store.canManage" class="tf-section">
          <text class="tf-label">添加玩家</text>
          <view class="rename-row">
            <input
              v-model="newPlayerName"
              class="rename-input"
              type="nickname"
              aria-label="新玩家昵称" placeholder="输入新玩家昵称"
              :maxlength="NICKNAME_LIMIT"
              @blur="(e: any) => { if (e?.detail?.value) newPlayerName = e.detail.value; }"
              @change="(e: any) => { if (e?.detail?.value) newPlayerName = e.detail.value; }"
            />
            <view role="button" tabindex="0" class="ink-btn ink-btn-primary rename-btn" hover-class="ink-btn-hover" @tap="onAddPlayer">
              添加
            </view>
          </view>
        </view>

        <view v-if="store.canManage" class="tf-section">
          <text class="tf-label">快捷给分</text>
          <view class="tf-quick-row">
            <view role="button" tabindex="0"
              v-for="preset in STEP_PRESETS"
              :key="preset.label"
              class="tf-num-chip"
              :class="{ 'tf-num-on': quickSteps.join('/') === preset.label }"
              @tap="onChangeQuickSteps(preset.values)"
            >
              {{ preset.label }}
            </view>
          </view>
        </view>

        <view class="tf-section">
          <text class="tf-label">当前玩家（共 {{ standings.length }} 人，最少保留 1 人）</text>
          <view class="manage-players">
            <view v-for="s in standings" :key="s.player.id" class="mp-row">
              <view class="mp-left">
                <image
                  v-if="s.player.avatarUrl"
                  class="rank-avatar"
                  :src="s.player.avatarUrl"
                  mode="aspectFill"
                />
                <view v-else class="color-dot" :style="{ backgroundColor: s.player.color }"></view>
                <text class="mp-name">{{ s.player.name }}</text>
              </view>
              <view role="button" tabindex="0"
                v-if="store.canManage && standings.length > 1"
                class="mp-del"
                @tap="onRemovePlayer(s.player.id)"
              >
                移出
              </view>
            </view>
          </view>
        </view>

        <view role="button" tabindex="0" v-if="!session?.archived" class="ink-btn ink-btn-danger manage-reset-btn" hover-class="ink-btn-hover" @tap="onConfirmReset">
          清零重开一轮
        </view>
      </view>
    </view>

    <!-- 弹窗 7：微信头像昵称认领 / 一键加入本局 -->
    <view v-if="showWechatClaim" class="modal-mask" @tap="showWechatClaim = false">
      <view role="dialog" aria-modal="true" aria-label="设置名片" class="ink-box sheet-card" @tap.stop>
        <!-- #ifdef MP-WEIXIN -->
        <view class="sheet-head">
          <text class="sheet-title">绑定我的微信头像和昵称</text>
          <view role="button" tabindex="0" class="close-x" aria-label="关闭" @tap="showWechatClaim = false">✕</view>
        </view>
        <text class="room-tip">
          点击头像和昵称框即可一键获取你的微信信息，进入房间后浏览器会自动记住你，下次进入无需重填。
        </text>

        <view class="claim-profile-row">
          <button
            class="claim-avatar-btn"
            open-type="chooseAvatar"
            @chooseavatar="onChooseClaimAvatar"
          >
            <image
              v-if="claimAvatar"
              class="claim-avatar-img"
              :src="claimAvatar"
              mode="aspectFill"
            />
            <view v-else class="claim-avatar-empty">点选头像</view>
          </button>
          <input
            v-model="claimNickname"
            class="claim-nick-input"
            type="nickname"
            aria-label="微信昵称" placeholder="点此自动填入微信昵称"
            :maxlength="NICKNAME_LIMIT"
            @blur="onClaimNicknameBlur"
            @change="onClaimNicknameBlur"
          />
        </view>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <view class="sheet-head">
          <text class="sheet-title">设置你的玩家名片</text>
          <view role="button" tabindex="0" class="close-x" aria-label="关闭" @tap="showWechatClaim = false">✕</view>
        </view>
        <text class="room-tip">
          轻点头像换图。保存后会同步更新本机名片。
        </text>

        <view class="claim-profile-row">
          <view role="button" tabindex="0" class="claim-avatar-btn" aria-label="更换头像" @tap="onCycleClaimAvatar">
            <image
              v-if="claimAvatar"
              class="claim-avatar-img"
              :src="claimAvatar"
              mode="aspectFill"
            />
            <view v-else class="claim-avatar-empty">点换头像</view>
          </view>
          <input
            v-model="claimNickname"
            class="claim-nick-input"
            type="text"
            aria-label="你的昵称" placeholder="输入你的昵称（如：大云）"
            :maxlength="NICKNAME_LIMIT"
            @blur="onClaimNicknameBlur"
            @confirm="onClaimNicknameBlur"
          />
          <view role="button" tabindex="0" class="reroll-btn" hover-class="ink-btn-hover" @tap="onRerollClaimProfile">
            换一个
          </view>
        </view>
        <!-- #endif -->

        <view role="button" tabindex="0" class="ink-btn ink-btn-primary tf-submit" hover-class="ink-btn-hover" @tap="onSubmitWechatClaim">
          {{ myPlayerId ? '保存我的名片' : '进入计分板' }}
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import ProfileSheet from '@/shared/components/ProfileSheet.vue';
import { NICKNAME_LIMIT, normalizeNickname } from '@/shared/utils/nickname';
import { onHide, onLoad, onShareAppMessage, onShow, onUnload } from '@dcloudio/uni-app';
import { useAppStore } from '@/shared/stores/app';
import { triggerVibrate } from '@/shared/utils/audio';
import { generateRandomWebProfile, nextPresetAvatarUri } from '@/shared/utils/avatars';
import { safeNavigateBack, shareTextNative } from '@/shared/utils/platform';
import { normalizeRoomCode } from '@/shared/utils/id';
import { processWechatAvatar } from '@/shared/utils/wechatProfile';
import {
  describeEvent,
  encodeSessionSnapshot,
  formatScoreNumber,
  formatSignedScore
} from '../../engine';
import { getScoreSyncAdapter, resolveCurrentPlayerId, useScoreboardStore } from '../../store';

const STEP_PRESETS = [
  { label: '1/5/10', values: [1, 5, 10] },
  { label: '1/2/5', values: [1, 2, 5] },
  { label: '10/50/100', values: [10, 50, 100] }
];

const appStore = useAppStore();
const store = useScoreboardStore();

const activePlayerId = ref('');
const customDeltaInput = ref('');
const renameInput = ref('');

const showTransfer = ref(false);
const transferTo = ref('');
const transferFroms = ref<string[]>([]);
const transferAmount = ref('');
const transferNote = ref('');

const showHistory = ref(false);
const showSettle = ref(false);
const showRoomModal = ref(false);
const showManage = ref(false);
const newPlayerName = ref('');
const showWechatClaim = ref(false);
const claimNickname = ref('');
const claimAvatar = ref('');

const session = computed(() => store.activeSession);
const pendingCount = computed(() => session.value?.pendingEventIds?.length || 0);
const pendingIds = computed(() => new Set(session.value?.pendingEventIds));
const conflict = computed(() => session.value?.conflicts?.find(c => !c.reviewed));
function reviewConflict() {
  const pair = conflict.value;
  if (!pair) return;
  const players = Object.fromEntries((session.value?.players || []).map(p => [p.id, p]));
  uni.showModal({
    title: '核对同号流水',
    content: '本机：' + describeEvent(pair.local, players) + '\n云端：' + describeEvent(pair.remote, players) +
      '\n采用云端后，本机原记录和关联的待发撤销会一并留档，不再自动补发。',
    confirmText: '采用云端',
    cancelText: '暂不处理',
    success: r => { if (r.confirm) store.acceptServerEvent(pair.local.id); },
  });
}
const canArchive = computed(() => session.value?.syncMode === 'local' ||
  (session.value?.syncMode === 'cloud' && store.management?.host && store.management.archived !== undefined));
function toggleArchive() {
  const next = !session.value?.archived;
  const version = store.management?.version;
  uni.showModal({
    title: next ? '确认结束记分？' : '恢复记分？',
    content: next ? '账本和流水全部保留。联机时请先确认所有人都没有待同步记录，归档后暂停写入。'
      : '恢复后可以继续记分，尚未上传的流水也会继续同步。',
    success: async r => {
      if (!r.confirm) return;
      try {
        if (version !== store.management?.version) throw new Error('账本有更新，请核对后重试');
        await store.setArchived(next);
        showManage.value = false;
      } catch (e) {
        uni.showToast({ title:(e as Error).message, icon:'none' });
        void store.manualSyncNow();
      }
    },
  });
}
const board = computed(() => store.activeBoard);
const standings = computed(() => board.value?.standings || []);
const sortedStandings = computed(() =>
  standings.value.slice().sort((a, b) => b.score - a.score)
);
const quickSteps = computed(() => session.value?.quickSteps || [1, 5, 10]);
const firstStep = computed(() => quickSteps.value[0] || 1);

const activePlayer = computed(() => {
  if (!activePlayerId.value || !session.value) return null;
  return session.value.players.find((p) => p.id === activePlayerId.value) || null;
});

const myPlayerId = computed(() => resolveCurrentPlayerId(session.value, appStore.clientId));

const myPlayer = computed(() => {
  if (!myPlayerId.value || !session.value) return null;
  return session.value.players.find((p) => p.id === myPlayerId.value && p.active) || null;
});

const myStanding = computed(() => {
  if (!myPlayerId.value) return null;
  return standings.value.find((s) => s.player.id === myPlayerId.value) || null;
});

const opponentStandings = computed(() =>
  standings.value.filter((s) => s.player.id !== myPlayerId.value)
);

const syncBadgeText = computed(() => {
  const cur = session.value;
  const code = cur?.roomCode;
  if (!cur || cur.syncMode === 'local' || !code) return '本地账本 · 仅本机';

  if (cur.syncMode === 'lan') {
    if (store.syncState === 'lan-live') {
      return `局域网在线(${store.lanPeerCount}台) · ${code}`;
    }
    if (store.syncState === 'lan-searching') {
      return `局域网等待同桌 · ${code}`;
    }
    return `局域网离线 · ${code}`;
  }

  switch (store.syncState) {
    case 'live':
      return `实时在线 · ${code}`;
    case 'polling':
      return `省额度同步 · ${code}`;
    case 'connecting':
      return `连接中 · ${code}`;
    case 'offline':
      return `离线本地存 · ${code}`;
    default:
      return `云房间 · ${code}`;
  }
});

const transferQuickValues = computed(() => {
  const base = quickSteps.value;
  const maxStep = base[base.length - 1] || 10;
  const set = new Set<number>([...base, maxStep * 2, maxStep * 5]);
  return Array.from(set).slice(0, 5);
});

const transferPreviewText = computed(() => {
  if (!transferTo.value || transferFroms.value.length === 0) return '';
  const amt = Number(transferAmount.value);
  if (!Number.isFinite(amt) || amt <= 0) return '';
  const toName = standings.value.find((s) => s.player.id === transferTo.value)?.player.name || '';
  const fromNames = transferFroms.value
    .map((id) => standings.value.find((s) => s.player.id === id)?.player.name || '')
    .filter(Boolean)
    .join('、');
  const total = Math.round(amt * transferFroms.value.length * 100) / 100;
  return `${fromNames} 各扣 ${formatScoreNumber(amt)} → ${toName} 得 +${formatScoreNumber(total)}`;
});

const invitation = ref<{
  code: string; hint?: 'cloud' | 'lan'; fallbackSnap?: string;
  from?: { id: string; code: string };
}>();
let joiningInvite = false;
function cancelInvite() {
  if (joiningInvite) return;
  if (store.currentRoom) {
    invitation.value = undefined;
    store.connectLiveSync();
    return;
  }
  safeNavigateBack('/packages/scoreboard/pages/lobby/index');
}
async function acceptInvite() {
  if (!invitation.value || joiningInvite) return;
  const { code, hint, fallbackSnap, from } = invitation.value;
  joiningInvite = true;
  uni.showLoading({ title: from ? '正在换房…' : `加入房间 ${code}…`, mask: true });
  let res;
  try {
    res = from
      ? await store.switchRoomFromInvite(from.id, code, hint, fallbackSnap)
      : await store.joinRoomAuto(code, hint, fallbackSnap);
  } catch (e) {
    res = { ok: false, message: (e as Error).message };
  } finally {
    joiningInvite = false;
    uni.hideLoading();
  }
  if (!res.ok) {
    uni.showToast({ title: res.message || '房间不存在', icon: 'none' });
    if (!store.currentRoom) {
      // Exit succeeded. A retry should only join the destination.
      invitation.value = { code, hint, fallbackSnap };
    } else if (store.currentRoom.id !== from?.id) {
      cancelInvite();
    }
    return;
  }
  invitation.value = undefined;
  if (res.usedFallback && res.message) {
    uni.showToast({ title: res.message, icon: 'none', duration: 2400 });
  }
  // 重复进入同一房间时，浏览器已自动识别 myPlayerId，不弹窗、不重复建人
  if (!myPlayerId.value) {
    if (appStore.hasWechatProfile) {
      const result = store.joinOrUpdateSelfProfile({
        nickname: appStore.nickname,
        avatarUrl: appStore.avatarUrl
      });
      if (result.ok) uni.showToast({ title: `已以「${appStore.nickname}」身份加入`, icon: 'none' });
    } else {
      openWechatClaimModal();
    }
  }
}

onLoad((options) => {
  const incomingRoom = options?.roomCode || options?.room || options?.r;
  const current = store.currentRoom;
  if (current && !incomingRoom && (options?.snapshot || (options?.id && options.id !== current.id))) {
    uni.showToast({ title: '已回到当前房间，换房请先在 管理 中退出', icon: 'none', duration: 3000 });
    store.connectLiveSync();
    return;
  }
  if (incomingRoom) {
    const code = String(incomingRoom).trim().toUpperCase();
    const hint =
      options.syncMode === 'lan' || options.syncMode === 'cloud'
        ? options.syncMode
        : undefined;
    const fallbackSnap = options.snapshot ? String(options.snapshot) : undefined;
    if (current && current.roomCode) {
      if (code !== normalizeRoomCode(code) || code.length < 4) {
        uni.showToast({ title: '邀请房间号无效', icon: 'none' });
        return;
      }
      if (code === current.roomCode && (!hint || hint === current.syncMode)) return;
      invitation.value = { code, hint, fallbackSnap, from: { id: current.id, code: current.roomCode } };
    } else {
      invitation.value = { code, hint, fallbackSnap };
    }
    return;
  }

  if (options?.snapshot) {
    const imported = store.importSharedSnapshot(String(options.snapshot));
    if (imported) {
      uni.showToast({ title: '已导入好友分享的账本', icon: 'none' });
      return;
    }
  }

  if (options?.id) {
    store.selectSession(decodeURIComponent(String(options.id)));
    if (options.claim === '1' && !myPlayerId.value) openWechatClaimModal();
  }

  if (!store.activeSession) {
    store.startNewSession({
      title: '朋友聚会计分',
      playerCount: 1,
      playerNames: [appStore.nickname || '我'],
      playerAvatars: [appStore.avatarUrl || ''],
      playerClientIds: [appStore.clientId]
    });
  }
  store.connectLiveSync();
});

function recoverNetwork() {
  if (store.currentRoom && !invitation.value) {
    void store.flushPendingOutbox();
    if (store.currentRoom.syncMode === 'cloud') getScoreSyncAdapter().notifyLocalActivity?.();
  }
}
onShow(() => {
  // #ifdef H5
  window.addEventListener('online', recoverNetwork);
  // #endif
  if ((!invitation.value || invitation.value.from) && store.activeSession) {
    store.connectLiveSync();
  }
});

function suspendBoard() {
  // #ifdef H5
  window.removeEventListener('online', recoverNetwork);
  // #endif
  if (store.currentRoom) void store.flushPendingOutbox();
  store.disconnectLiveSync();
}
onHide(suspendBoard);
onUnload(suspendBoard);

function onGiveScore(targetPlayerId: string, amount: number) {
  if (!Number.isFinite(amount) || amount <= 0) return;
  const fromId = myPlayerId.value;
  if (!fromId) {
    uni.showToast({ title: '请先设置你的昵称加入本局，再给好友给分', icon: 'none' });
    openWechatClaimModal();
    return;
  }
  if (fromId === targetPlayerId) {
    uni.showToast({ title: '不能给自己加分，请点其他好友给分', icon: 'none' });
    return;
  }
  const actorName = myPlayer.value?.name || appStore.nickname;
  store.giveScore(fromId, targetPlayerId, amount, actorName);
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function openPlayerModal(playerId: string) {
  const target = session.value?.players.find((p) => p.id === playerId);
  if (!target) return;
  activePlayerId.value = playerId;
  customDeltaInput.value = '';
  renameInput.value = normalizeNickname(target.name);
}

function onPlayerQuickGive(amount: number) {
  if (!activePlayerId.value) return;
  onGiveScore(activePlayerId.value, amount);
}

function onSubmitCustomGive() {
  if (!activePlayerId.value) return;
  const val = Number(customDeltaInput.value);
  if (!Number.isFinite(val) || val <= 0) {
    uni.showToast({ title: '请输入大于 0 的数字', icon: 'none' });
    return;
  }
  onGiveScore(activePlayerId.value, val);
  triggerVibrate('correct', appStore.vibrateEnabled);
  customDeltaInput.value = '';
  activePlayerId.value = '';
}

function onRenameBlur(e: { detail?: { value?: string } }) {
  const val = (e?.detail?.value || '').trim();
  if (val) {
    renameInput.value = val;
  }
}

async function onChooseActivePlayerAvatar(e: { detail?: { avatarUrl?: string } }) {
  if (!activePlayerId.value) return;
  const raw = e?.detail?.avatarUrl;
  if (!raw) return;
  const saved = await processWechatAvatar(raw);
  if (!saved) return;
  store.updatePlayerProfile(activePlayerId.value, { avatarUrl: saved });
  if (activePlayer.value?.clientId === appStore.clientId) {
    appStore.setAvatarUrl(saved);
  }
  uni.showToast({ title: '已更新微信头像', icon: 'success' });
}

function copyAccessId() {
  if (store.management) uni.setClipboardData({ data: store.management.accessId });
}

function exitRoom() {
  uni.showModal({
    title: '退出当前房间？',
    content: store.management && !store.management.host
      ? '本机保留账本，退出后停止同步。'
      : '本机停止联机，保留历史账本。不会解散云房间。',
    success: async (r) => {
      if (!r.confirm) return;
      try {
        await store.exitCurrentRoom();
        showManage.value = false;
        uni.redirectTo({ url: '/packages/scoreboard/pages/lobby/index' });
      } catch (e) {
        uni.showToast({ title: (e as Error).message, icon: 'none' });
      }
    }
  });
}

function onConfirmRename() {
  if (!activePlayerId.value) return;
  if (!renameInput.value.trim()) {
    uni.showToast({ title: '昵称不能为空', icon: 'none' });
    return;
  }
  store.renamePlayer(activePlayerId.value, renameInput.value);
  uni.showToast({ title: '已保存昵称', icon: 'success' });
}

function openWechatClaimModal() {
  const curSelf = myPlayer.value;
  claimNickname.value =
    curSelf?.name && curSelf.name !== '我'
      ? normalizeNickname(curSelf.name)
      : appStore.nickname === '我'
        ? ''
        : appStore.nickname;
  claimAvatar.value = curSelf?.avatarUrl || appStore.avatarUrl || '';
  showWechatClaim.value = true;
}

async function onChooseClaimAvatar(e: { detail?: { avatarUrl?: string } }) {
  const raw = e?.detail?.avatarUrl;
  if (!raw) return;
  const saved = await processWechatAvatar(raw);
  if (saved) {
    claimAvatar.value = saved;
    appStore.setAvatarUrl(saved);
  }
}

function onClaimNicknameBlur(e: { detail?: { value?: string } }) {
  const val = (e?.detail?.value || '').trim();
  if (val) {
    claimNickname.value = val;
  }
}

function onSubmitWechatClaim() {
  const cleanName = normalizeNickname(claimNickname.value);
  if (!cleanName) {
    uni.showToast({ title: '请先输入你的昵称', icon: 'none' });
    return;
  }
  appStore.setProfile({ nickname: cleanName, avatarUrl: claimAvatar.value });
  const res = store.joinOrUpdateSelfProfile({
    nickname: cleanName,
    avatarUrl: claimAvatar.value
  });
  if (!res.ok) return;
  showWechatClaim.value = false;
  triggerVibrate('correct', appStore.vibrateEnabled);
  uni.showToast({
    title: res.action === 'updated' ? '已更新我的名片' : '已加入本局计分',
    icon: 'success'
  });
}

function openTransferModal() {
  const other = standings.value.find((s) => s.player.id !== myPlayerId.value)?.player.id || '';
  transferTo.value = other || standings.value[0]?.player.id || '';
  if (myPlayerId.value && myPlayerId.value !== transferTo.value) {
    transferFroms.value = [myPlayerId.value];
  } else {
    transferFroms.value = standings.value
      .filter((s) => s.player.id !== transferTo.value)
      .slice(0, 1)
      .map((s) => s.player.id);
  }
  transferAmount.value = String(quickSteps.value[0] || 1);
  transferNote.value = '';
  showTransfer.value = true;
}

function onPickTransferTo(id: string) {
  transferTo.value = id;
  transferFroms.value = transferFroms.value.filter((fid) => fid !== id);
}

function onToggleTransferFrom(id: string) {
  if (id === transferTo.value) return;
  if (transferFroms.value.includes(id)) {
    transferFroms.value = transferFroms.value.filter((fid) => fid !== id);
  } else {
    transferFroms.value = [...transferFroms.value, id];
  }
}

function onSelectAllOthers() {
  if (!transferTo.value) return;
  transferFroms.value = standings.value
    .map((s) => s.player.id)
    .filter((id) => id !== transferTo.value);
}

function onSubmitTransfer() {
  const amt = Number(transferAmount.value);
  if (!transferTo.value || transferFroms.value.length === 0) {
    uni.showToast({ title: '请选择得分人和付分人', icon: 'none' });
    return;
  }
  if (!Number.isFinite(amt) || amt <= 0) {
    uni.showToast({ title: '请输入大于 0 的分值', icon: 'none' });
    return;
  }
  store.addTransfer(transferFroms.value, transferTo.value, amt, appStore.nickname, transferNote.value);
  triggerVibrate('correct', appStore.vibrateEnabled);
  showTransfer.value = false;
}

function onUndoLast() {
  const target = board.value?.lastUndoableEventId;
  if (!target) {
    uni.showToast({ title: '没有可撤销的记录', icon: 'none' });
    return;
  }
  store.undoEvent(target, appStore.nickname);
  triggerVibrate('tap', appStore.vibrateEnabled);
  uni.showToast({ title: '已撤销上一笔', icon: 'none' });
}

function onUndoSpecific(eventId: string) {
  const row = board.value?.history.find(item => item.event.id === eventId);
  if (!row?.canUndo) return;
  uni.showModal({
    title: '撤销这笔记分？',
    content: row.summary + '。会新增一条撤销流水，原记录保留。',
    success(r) {
      if (!r.confirm || !board.value?.history.some(item => item.event.id === eventId && item.canUndo)) return;
      store.undoEvent(eventId, appStore.nickname);
      triggerVibrate('tap', appStore.vibrateEnabled);
    },
  });
}

function onConfirmReset() {
  uni.showModal({
    title: '清零重开一轮',
    content: '所有玩家将回到初始分，历史流水依然保留，确认清零吗？',
    confirmColor: '#BE123C',
    success(res) {
      if (res.confirm) {
        store.resetRound(appStore.nickname);
        showSettle.value = false;
        showManage.value = false;
        triggerVibrate('finish', appStore.vibrateEnabled);
      }
    }
  });
}

function openRoomModal() {
  showRoomModal.value = true;
}

async function onUpgradeToCloud() {
  uni.showLoading({ title: '开启联机房间…' });
  const res = await store.enableCloudRoom();
  uni.hideLoading();
  if (!res.ok) {
    uni.showModal({
      title: '开启失败',
      content: res.message || '在线联机服务暂未就绪，请稍后再试',
      showCancel: false
    });
    return;
  }
  uni.showToast({ title: `房间 ${res.roomCode} 已开启`, icon: 'success' });
}

async function onManualSync() {
  const ok = await store.manualSyncNow();
  triggerVibrate('tap', appStore.vibrateEnabled);
  uni.showToast({
    title: ok ? '已同步最新分数' : store.syncError || '同步失败',
    icon: ok ? 'success' : 'none'
  });
}

function onCycleClaimAvatar() {
  claimAvatar.value = nextPresetAvatarUri(claimAvatar.value);
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function onRerollClaimProfile() {
  const next = generateRandomWebProfile({
    nickname: claimNickname.value,
    avatarUrl: claimAvatar.value
  });
  claimNickname.value = next.nickname;
  claimAvatar.value = next.avatarUrl;
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function buildWebBaseUrl(): string {
  // #ifdef H5
  if (typeof window !== 'undefined') {
    return `${window.location.origin}${window.location.pathname}`;
  }
  // #endif
  return 'https://dayun25.github.io/box/';
}

function onWebShareInvite() {
  const cur = session.value;
  if (!cur) return;
  const baseUrl = buildWebBaseUrl();
  if (cur.syncMode !== 'local' && cur.roomCode) {
    const modeQuery = cur.syncMode === 'cloud' ? '' : `&syncMode=${cur.syncMode}`;
    const url = `${baseUrl}?r=${encodeURIComponent(cur.roomCode)}${modeQuery}`;
    shareTextNative({
      title: `加入「${cur.title}」计分房`,
      summary: `快来加入「${cur.title}」实时计分房（房间号 ${cur.roomCode}），点链接直接落座：`,
      url
    });
    return;
  }
  const snap = encodeSessionSnapshot(cur);
  const url = `${baseUrl}?snapshot=${encodeURIComponent(snap)}`;
  shareTextNative({
    title: `「${cur.title}」计分快照`,
    summary: `「${cur.title}」当前计分账本，点链接查看或接手记分：`,
    url
  });
}

function onWebShareBill() {
  const cur = session.value;
  if (!cur) return;
  const rankLines = standings.value.map(
    (item, idx) => `${idx + 1}. ${item.player.name}：${formatSignedScore(item.score)}`
  );
  const transferLines = (board.value?.settlement || []).map(
    (tr) => `${tr.fromName} → ${tr.toName}：${formatScoreNumber(tr.amount)}`
  );
  const summaryParts = [
    `【${cur.title} · 结算账单】`,
    ...rankLines,
    ...(transferLines.length > 0 ? ['', '推荐转账方案：', ...transferLines] : [])
  ];
  const baseUrl = buildWebBaseUrl();
  const url =
    cur.syncMode !== 'local' && cur.roomCode
      ? `${baseUrl}?r=${encodeURIComponent(cur.roomCode)}`
      : undefined;
  shareTextNative({
    title: `「${cur.title}」结算账单`,
    summary: summaryParts.join('\n'),
    url
  });
}

function onCopyRoomCode() {
  const code = session.value?.roomCode;
  if (!code) return;
  uni.setClipboardData({
    data: code,
    success() {
      uni.showToast({ title: `已复制 ${code}`, icon: 'success' });
    }
  });
}

function openManageModal() {
  newPlayerName.value = '';
  showManage.value = true;
}

function onAddPlayer() {
  if (!store.addPlayer(newPlayerName.value || `玩家${standings.value.length + 1}`)) return;
  newPlayerName.value = '';
  uni.showToast({ title: '已添加玩家', icon: 'success' });
}

function onRemovePlayer(playerId: string) {
  if (!store.removePlayer(playerId)) {
    uni.showToast({ title: '至少需要保留 1 位玩家', icon: 'none' });
  }
}

function onChangeQuickSteps(values: number[]) {
  store.updateSessionSettings({ quickSteps: values });
  triggerVibrate('tap', appStore.vibrateEnabled);
}

function onOpenVersus() {
  uni.navigateTo({
    url: '/packages/scoreboard/pages/versus/index'
  });
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function onBack() {
  if (store.currentRoom) {
    uni.reLaunch({ url: '/pages/hub/index' });
    return;
  }
  safeNavigateBack('/packages/scoreboard/pages/lobby/index');
}

onShareAppMessage(() => {
  const cur = session.value;
  if (cur && cur.syncMode !== 'local' && cur.roomCode) {
    const modeLabel = cur.syncMode === 'lan' ? '局域网' : '实时';
    const snapQuery =
      cur.syncMode === 'lan' ? `&snapshot=${encodeSessionSnapshot(cur)}` : '';
    return {
      title: `快来加入「${cur.title}」${modeLabel}计分房（房间号 ${cur.roomCode}）`,
      path: `/packages/scoreboard/pages/board/index?roomCode=${encodeURIComponent(
        cur.roomCode
      )}&syncMode=${cur.syncMode}${snapQuery}`
    };
  }
  if (cur) {
    const snap = encodeSessionSnapshot(cur);
    return {
      title: `「${cur.title}」当前计分战绩，点开查看或接手记分`,
      path: `/packages/scoreboard/pages/board/index?snapshot=${snap}`
    };
  }
  return {
    title: '全能聚会计分板 — 朋友线下开局神器',
    path: '/packages/scoreboard/pages/lobby/index'
  };
});
</script>

<style scoped>
.board-page {
  height: 100vh;
  overflow: hidden;
  padding-top: calc(env(safe-area-inset-top) + 42px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* #ifdef H5 */
.board-page {
  height: 100dvh;
  padding-top: calc(env(safe-area-inset-top) + 14px);
}
/* #endif */

.top-bar {
  flex-shrink: 0;
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.board-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
  overflow: hidden;
}

.board-scroll-inner {
  padding: 2px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.top-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  min-width: 44px;
  height: 44px;
  margin-left: -8px;
}

.title-col {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.board-title {
  font-size: 17px;
  font-weight: 900;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sync-badge {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
}
.pending-strip {
  background: #fff0b5;
  color: #573805;
  padding: 6px 12px;
  border-radius: 8px;
  font-weight: 700;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.pending-strip .retry { padding: 6px; text-decoration: underline; }

.sync-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  border: 1px solid #1A1A2E;
}

.st-live,
.st-lan-live {
  background-color: #12B872;
}

.st-lan-searching {
  background-color: #14B8A6;
}

.st-polling,
.st-connecting {
  background-color: #FFD233;
}

.st-offline {
  background-color: #FF4D4F;
}

.st-local {
  background-color: #94A3B8;
}

.sync-txt {
  font-size: 11px;
  font-weight: 700;
  color: #5C5E74;
}

.top-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.sync-now-btn {
  line-height: 44px;
  padding: 0 6px;
  font-size: 14px;
  font-weight: 700;
}

.profile-pill-btn {
  height: 34px;
  padding: 0 9px 0 5px;
  border-radius: 999px;
  border: 2px solid #1A1A2E;
  background-color: #FFFFFF;
  box-shadow: 0 2px 0 #1A1A2E;
  display: flex;
  align-items: center;
  gap: 4px;
}

.mini-top-avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1.5px solid #1A1A2E;
}

.mini-top-ico {
  font-size: 14px;
}

.mini-top-txt {
  font-size: 11px;
  font-weight: 900;
  color: #1A1A2E;
}

.duel-avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 2px solid #1A1A2E;
  flex-shrink: 0;
}

.p-avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1.5px solid #1A1A2E;
  flex-shrink: 0;
}

.rank-avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1.5px solid #1A1A2E;
  flex-shrink: 0;
}

.vs-btn {
  line-height: 40px;
  padding: 0 10px;
  font-size: 14px;
  font-weight: 800;
  background: var(--accent-yellow);
  border: 2px solid var(--ink);
  border-radius: 10px;
}

/* ============ 2 人大屏对决 ============ */
.duel-wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.duel-card {
  border: 2.5px solid #1A1A2E;
  border-radius: 22px;
  box-shadow: 0 4px 0 #1A1A2E;
  padding: 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.duel-card-self {
  padding-bottom: 22px;
}

.duel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.duel-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.crown {
  font-size: 13px;
  flex: none;
}

.duel-name {
  font-size: 19px;
  font-weight: 900;
}

.duel-edit {
  font-size: 14px;
  font-weight: 700;
  flex-shrink: 0;
}

.duel-score-row {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 0;
}

.duel-score {
  font-size: 68px;
  font-weight: 900;
  line-height: 1;
  color: #1A1A2E;
}

.duel-steps {
  display: flex;
  gap: 8px;
}

.step-pill {
  flex: 1;
  height: 42px;
  border-radius: 12px;
  border: 2px solid #1A1A2E;
  box-shadow: 0 2px 0 #1A1A2E;
  background-color: rgba(255, 255, 255, 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 900;
}

.step-pill-plus {
  background-color: #1A1A2E;
  color: #FFD233;
}

/* ============ 多人网格 ============ */
.multi-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 11px;
}

.player-card {
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.p-bar {
  height: 7px;
}

.p-body {
  flex: 1;
  padding: 12px 12px 10px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
}

.p-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.p-name-wrap {
  display: flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
}

.crown-sm {
  font-size: 12px;
  flex: none;
}

.p-name {
  font-size: 16px;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.p-delta {
  font-size: 11px;
  font-weight: 800;
  color: #5C5E74;
  flex-shrink: 0;
}

.pos {
  color: #059669;
}

.neg {
  color: #DC2626;
}

.p-score {
  font-size: 36px;
  font-weight: 900;
  line-height: 1.05;
  text-align: center;
  margin: 4px 0;
}

.p-quick {
  display: flex;
  border-top: 2px solid #1A1A2E;
}

.pq-btn {
  flex: 1;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 900;
  background-color: #FFFBF0;
}

.pq-plus-only {
  background-color: #FFD233;
  font-size: 16px;
}

.pq-self-bar {
  background-color: #F4F1E8;
  color: #5C5E74;
  font-size: 12.5px;
  font-weight: 800;
}

.player-card-self {
  border-color: #0F766E;
}

.self-tag {
  background-color: #1A1A2E;
  color: #FFD233;
  font-size: 11px;
  font-weight: 900;
  padding: 2px 7px;
  border-radius: 999px;
}

.self-tag-sm {
  background-color: #1A1A2E;
  color: #FFD233;
  font-size: 10px;
  font-weight: 900;
  padding: 1px 5px;
  border-radius: 999px;
  flex-shrink: 0;
}

.self-duel-badge {
  padding: 8px 14px;
  border-radius: 12px;
  border: 2px solid #1A1A2E;
  background-color: rgba(255, 255, 255, 0.78);
  font-size: 13px;
  font-weight: 900;
  color: #1A1A2E;
}

.self-duel-tip {
  text-align: center;
  font-size: 12px;
  font-weight: 800;
  color: rgba(26, 26, 46, 0.75);
  padding: 6px 0 2px;
}

.give-hint {
  font-size: 12px;
  font-weight: 800;
  color: #0F766E;
  background-color: #F0FDFA;
  border: 1.5px solid #0D9488;
  border-radius: 10px;
  padding: 7px 10px;
}

.self-modal-tip {
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.5;
  color: #5C5E74;
  background-color: #F4F1E8;
  border: 1.5px dashed #94A3B8;
  border-radius: 10px;
  padding: 10px 12px;
}

.add-player-card {
  border: 2px dashed #1A1A2E;
  border-radius: 18px;
  background-color: rgba(255, 255, 255, 0.72);
  padding: 12px 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 128px;
}

.add-card-btn {
  width: 100%;
  height: 38px;
  padding: 0 8px;
  margin: 0;
  border-radius: 11px;
  border: 2px solid #1A1A2E;
  background-color: #FFFBF0;
  box-shadow: 0 2px 0 #1A1A2E;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12.5px;
  font-weight: 900;
  color: #1A1A2E;
  line-height: 1;
}

.add-card-btn::after {
  border: none;
}

.add-card-invite {
  background-color: #5EEAD4;
}

.sheet-avatar-btn {
  width: 34px;
  height: 34px;
  padding: 0;
  margin: 0;
  border-radius: 50%;
  border: 2px solid #1A1A2E;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
  line-height: 1;
}

.sheet-avatar-btn::after {
  border: none;
}

.sheet-avatar-img {
  width: 30px;
  height: 30px;
  border-radius: 50%;
}

.sheet-avatar-dot {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
}

.delta-act-wide {
  width: 96px;
  height: 40px;
  font-size: 14px;
  flex-shrink: 0;
}

.claim-profile-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.claim-avatar-btn {
  width: 54px;
  height: 54px;
  padding: 0;
  margin: 0;
  border-radius: 50%;
  border: 2px solid #1A1A2E;
  background-color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
  line-height: 1.1;
}

.claim-avatar-btn::after {
  border: none;
}

.claim-avatar-img {
  width: 50px;
  height: 50px;
  border-radius: 50%;
}

.claim-avatar-empty {
  font-size: 10px;
  font-weight: 900;
  color: #5C5E74;
  text-align: center;
  padding: 0 4px;
}

.claim-nick-input {
  flex: 1;
  min-width: 0;
  height: 42px;
  padding: 0 12px;
  border: 2px solid #1A1A2E;
  border-radius: 12px;
  background-color: #FFFFFF;
  font-size: 14px;
  font-weight: 800;
}

.reroll-btn {
  height: 42px;
  padding: 0 10px;
  border-radius: 12px;
  border: 2px solid #1A1A2E;
  background-color: #FFD233;
  box-shadow: 0 2px 0 #1A1A2E;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12.5px;
  font-weight: 900;
  color: #1A1A2E;
  flex-shrink: 0;
}

.summary-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 4px;
}

.sum-txt {
  font-size: 12px;
  font-weight: 700;
  color: #5C5E74;
}

.sum-tip {
  font-size: 12px;
  font-weight: 800;
  color: #1A1A2E;
}

/* ============ 仅自己时的等待入座引导卡 ============ */
.empty-table-card {
  padding: 4vh 10px 18px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 14px;
}

.empty-table-art {
  width: 156px;
  height: 142px;
}

.empty-table-title {
  font-size: 16.5px;
  font-weight: 900;
  color: #1A1A2E;
}

.empty-table-code {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #0F766E;
  background-color: #CCFBF1;
  border: 1.5px solid #1A1A2E;
  padding: 4px 12px;
  border-radius: 999px;
}

.empty-table-actions {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin-top: 6px;
}

.empty-act-invite {
  width: 100%;
  height: 44px;
  background-color: #5EEAD4;
  color: #1A1A2E;
  font-size: 14px;
}

.empty-act-add {
  width: 100%;
  height: 48px;
  background: var(--accent-yellow);
  font-size: 16px;
}

.duel-add-row {
  display: flex;
  gap: 8px;
}

.duel-mini-btn {
  flex: 1;
  height: 40px;
  padding: 0 10px;
  margin: 0;
  border-radius: 12px;
  border: 2px dashed #1A1A2E;
  background-color: rgba(255, 255, 255, 0.78);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 900;
  color: #1A1A2E;
  line-height: 1;
}

.duel-mini-btn::after {
  border: none;
}

.duel-mini-invite {
  border-style: solid;
  background-color: #5EEAD4;
  box-shadow: 0 2px 0 #1A1A2E;
}

/* ============ 底部专属「我的战绩 + 流水」底栏 ============ */
.dock-bar {
  flex-shrink: 0;
  z-index: 30;
  padding: 10px 14px calc(env(safe-area-inset-bottom) + 12px);
  background-color: #FFFBF0;
  border-top: 2.5px solid #1A1A2E;
  box-shadow: 0 -4px 14px rgba(26, 26, 46, 0.08);
}

.self-dock-inner {
  width: 100%;
  max-width: 520px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.self-dock-left {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex: 1;
}

.self-dock-avatar-wrap {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 2px solid #1A1A2E;
  box-shadow: 0 2px 0 #1A1A2E;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
}

.self-dock-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
}

.self-dock-avatar-fallback {
  font-size: 20px;
}

.self-dock-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.self-dock-name-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.self-dock-crown {
  font-size: 12px;
  flex: none;
}

.self-dock-name {
  font-size: 14.5px;
  font-weight: 900;
  color: #1A1A2E;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.self-dock-sub {
  font-size: 11px;
  font-weight: 700;
  color: #5C5E74;
}

.self-dock-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.self-dock-score {
  font-size: 28px;
  font-weight: 900;
  line-height: 1;
  color: #1A1A2E;
  min-width: 36px;
  text-align: right;
}

.dock-history-btn {
  height: 42px;
  padding: 0 13px;
  border: 2px solid #1A1A2E;
  border-radius: 13px;
  box-shadow: 0 3px 0 #1A1A2E;
  background-color: #1A1A2E;
  color: #FFD233;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  flex-shrink: 0;
}

.dock-history-txt {
  font-size: 13px;
  font-weight: 900;
  color: #FFD233;
}

.dock-history-count {
  font-size: 11px;
  font-weight: 900;
  color: #1A1A2E;
  background-color: #FFD233;
  padding: 1px 6px;
  border-radius: 999px;
}

.manage-reset-btn {
  width: 100%;
  height: 42px;
  font-size: 13.5px;
  margin-top: 4px;
}

.dock-settle {
  background-color: #1A1A2E;
  color: #FFFFFF;
}

.dock-disabled {
  opacity: 0.42;
}

/* ============ 弹窗公共 ============ */
.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 99;
  background-color: rgba(26, 26, 46, 0.62);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: 12px;
}

.sheet-card {
  overflow-y: auto;
  width: 100%;
  max-width: 440px;
  background-color: #FFFBF0;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 88vh;
}

.sheet-tall { height: min(74vh, 620px); }
.archive-card { padding: 16px; display: flex; flex-direction: column; gap: 12px; margin: 0 14px 12px; }
.archive-card .rank-row { justify-content: space-between; }
.archive-card .rename-btn { flex: none; }

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sheet-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.color-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1.5px solid #1A1A2E;
  flex-shrink: 0;
}

.sheet-title {
  font-size: 16px;
  font-weight: 900;
}

.sheet-cur {
  font-size: 12px;
  font-weight: 800;
  color: #5C5E74;
}

.close-x {
  min-width: 42px;
  height: 42px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
}

.step-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.step-item {
  height: 40px;
  font-size: 15px;
}

.step-neg {
  background-color: #FFE4E6;
  color: #BE123C;
}

.step-pos {
  background-color: #D1FAE5;
  color: #065F46;
}

.custom-delta-row,
.rename-row {
  display: flex;
  gap: 8px;
}

.delta-input,
.rename-input,
.note-input {
  flex: 1;
  height: 40px;
  padding: 0 10px;
  border: 2px solid #1A1A2E;
  border-radius: 10px;
  background-color: #FFFFFF;
  font-size: 14px;
  font-weight: 800;
}

.note-input {
  height: 36px;
  font-size: 12.5px;
  font-weight: 700;
}

.delta-act,
.rename-btn {
  width: 68px;
  height: 40px;
  font-size: 13px;
}

/* ============ 划账弹窗 ============ */
.tf-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tf-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.tf-label {
  font-size: 12px;
  font-weight: 800;
  color: #5C5E74;
}

.tf-all {
  font-size: 11.5px;
  font-weight: 900;
  color: #1A1A2E;
  background-color: #FFD233;
  border: 1.5px solid #1A1A2E;
  padding: 2px 8px;
  border-radius: 999px;
}

.tf-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.tf-chip {
  padding: 6px 12px;
  border-radius: 10px;
  border: 2px solid #1A1A2E;
  background-color: #FFFFFF;
  font-size: 13px;
  font-weight: 800;
}

.tf-chip-win {
  background-color: #12B872;
  color: #FFFFFF;
}

.tf-chip-pay {
  background-color: #FF8787;
  color: #1A1A2E;
}

.tf-chip-disabled {
  opacity: 0.35;
}

.tf-quick-row {
  display: flex;
  gap: 6px;
}

.tf-num-chip {
  flex: 1;
  height: 34px;
  border: 1.5px solid #1A1A2E;
  border-radius: 9px;
  background-color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12.5px;
  font-weight: 900;
}

.tf-num-on {
  background-color: #FFD233;
}

.tf-preview {
  background-color: #1A1A2E;
  color: #FFD233;
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 12.5px;
  font-weight: 800;
  text-align: center;
}

.tf-submit {
  height: 44px;
  font-size: 15px;
}

/* ============ 流水与结账 ============ */
.hist-scroll {
  flex: 1;
  height: 0;
}

.empty-tip {
  text-align: center;
  padding: 24px 12px;
  font-size: 13px;
  font-weight: 700;
  color: #5C5E74;
}

.log-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 0;
  border-bottom: 1px solid var(--paper-rule);
}

.log-undone {
  opacity: 0.48;
  text-decoration: line-through;
}

.log-left {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.log-text {
  font-size: 13px;
  font-weight: 900;
}

.log-sub {
  font-size: 11px;
  font-weight: 600;
  color: #5C5E74;
}

.log-undo {
  min-width: 44px;
  color: #a12830;
  font-size: 14px;
  font-weight: 800;
  flex-shrink: 0;
  background: transparent;
  border: none;
  box-shadow: none;
}

.settle-block {
  margin-bottom: 14px;
}

.settle-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.settle-h {
  display: block;
  font-size: 15px;
  font-weight: 800;
  margin-bottom: 8px;
}

.settle-head-row .settle-h {
  margin-bottom: 0;
}

.warn-tag {
  font-size: 10.5px;
  font-weight: 800;
  color: #9A3412;
  background-color: #FFEDD5;
  padding: 2px 8px;
  border-radius: 999px;
}

.rank-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 4px;
  border-bottom: 1px solid var(--paper-rule);
}

.rank-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rank-num {
  font-size: 12px;
  font-weight: 900;
  color: #5C5E74;
}

.rank-name {
  font-size: 16px;
  font-weight: 700;
}

.rank-right {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 5px;
  overflow-wrap: anywhere;
}

.rank-score {
  font-size: 17px;
  font-weight: 900;
}

.rank-net {
  font-size: 12px;
  font-weight: 800;
}

.transfer-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.tr-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  background-color: #FEF3C7;
  border: 2px solid #1A1A2E;
  border-radius: 12px;
  font-size: 13.5px;
  font-weight: 900;
}

.tr-arrow {
  font-size: 11.5px;
  color: #5C5E74;
}

.tr-amt {
  background-color: #1A1A2E;
  color: #FFD233;
  padding: 2px 10px;
  border-radius: 999px;
}

.settle-actions {
  display: flex;
  gap: 8px;
}

.share-btn {
  flex: 1.4;
  height: 42px;
  font-size: 13.5px;
}

.reset-btn {
  flex: 1;
  height: 42px;
  font-size: 13px;
}

/* ============ 房间弹窗 ============ */
.room-code-box {
  background-color: #1A1A2E;
  color: #FFFBF0;
  border-radius: 14px;
  padding: 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.rc-label {
  font-size: 11.5px;
  color: rgba(255, 251, 240, 0.75);
}

.rc-val {
  font-size: 32px;
  font-weight: 900;
  letter-spacing: 5px;
  color: #FFD233;
}

.rc-state {
  font-size: 11.5px;
  color: #5EEAD4;
  font-weight: 700;
}

.room-tip {
  font-size: 12.5px;
  line-height: 1.55;
  color: #5C5E74;
  font-weight: 600;
}

.room-btns {
  display: flex;
  gap: 8px;
}

.room-btns-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.room-btn {
  flex: 1;
  min-height: 46px;
  font-size: 15px;
}

.room-btn-lan {
  flex: 1;
  height: 42px;
  font-size: 13px;
  background-color: #5EEAD4;
  color: #1A1A2E;
}

.room-btn-lan-full {
  width: 100%;
  height: 44px;
  font-size: 13.5px;
  background-color: #5EEAD4;
  color: #1A1A2E;
}

.switch-mode-link {
  text-align: center;
  font-size: 12px;
  font-weight: 800;
  color: #0F766E;
  padding: 4px 0;
}

.manage-players {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 180px;
  overflow-y: auto;
}

.mp-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  border-bottom: 1px solid var(--paper-rule);
}

.mp-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mp-name {
  font-size: 13.5px;
  font-weight: 800;
}

.mp-del {
  font-size: 11.5px;
  font-weight: 800;
  color: #BE123C;
  background-color: #FFE4E6;
  padding: 3px 9px;
  border-radius: 8px;
  border: 1px solid #1A1A2E;
}
.board-title { font-size: 19px; }
.sync-txt, .self-dock-sub, .log-sub { font-size: 13px; }
.sync-badge { min-height: 24px; }
.give-caption { text-align: center; font-size: 14px; }
.duel-name-row, .sheet-title-row, .mp-left, .rank-left { min-width: 0; }
.duel-name, .duel-score, .p-score, .sheet-title, .rank-name, .mp-name { overflow-wrap: anywhere; }
.duel-score-row { padding: clamp(12px, 4vh, 54px) 0; }
.duel-score { font-size: clamp(64px, 12vh, 110px); }
.duel-head, .step-pill, .pq-btn, .duel-mini-btn, .rename-btn, .step-item, .tf-num-chip, .log-undo, .mp-del { min-height: 44px; }
.p-head { flex-wrap: wrap; }
.p-body { min-height: 104px; }
.p-name-wrap { gap: 6px; }
.p-name-wrap .crown-sm, .self-dock-crown { color: #784500; }
.p-delta, .sheet-cur { font-size: 14px; }
.sheet-cur, .log-undo, .mp-del { flex-shrink: 0; }
.sheet-card > view { flex-shrink: 0; }
.sheet-card > .rename-btn, .archive-card .rename-btn { width: 100%; font-size: 15px; }
.sheet-title { font-size: 18px; }
.sheet-card .ink-btn-primary { color: var(--ink); background: var(--accent-yellow); }
.sheet-card input { font-size: 16px; min-width: 0; min-height: 44px; }
.sheet-card .tf-label, .sheet-card .log-text, .sheet-card .room-tip { font-size: 14px; }
.mp-del { line-height: 32px; }
.modal-mask { padding-bottom: calc(12px + var(--sa-bottom)); }
.room-btns-col .room-btn { flex: none; }
@media (max-width: 360px) {
  .top-left, .top-right, .self-dock-right { gap: 4px; }
  .board-title { font-size: 16px; }
  .p-name-wrap { flex-wrap: wrap; }
  .p-body { padding: 8px; }
  .sync-now-btn { padding: 0 3px; }
  .self-dock-score { font-size: 21px; }
  .self-dock-sub { font-size: 11px; }
}
.history-card .hist-scroll { height: auto; flex: none; max-height: 62vh; }
.history-card .log-text { font-size: 16px; }
.p-quick .pq-btn { font-size: 16px; }
.add-player-card .add-card-btn { background: transparent; border: 0; box-shadow: none; padding: 0; min-height: 44px; font-size: 14px; }
.sheet-card .room-btns { flex-wrap: wrap; }
.sheet-card .room-btns > view { min-width: 82px; }
.sheet-card .room-btns .room-btn-lan { min-height: 46px; }
.sheet-card .settle-actions { flex-wrap: wrap; }
.self-dock-name-row { min-width: 0; }
.self-dock-score { overflow-wrap: anywhere; max-width: 30vw; }
@media (max-width: 360px) {
  .sheet-card { padding: 12px; }
  .sheet-card .sheet-title { font-size: 16px; }
}
</style>
