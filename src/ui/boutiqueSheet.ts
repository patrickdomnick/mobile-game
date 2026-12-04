import type { ProceduralSoundscape } from '../audio/soundscape';
import {
  ALL_COSMETICS,
  COSMETIC_CATALOG_STATS,
  getAvatarColorForSkin,
  getCosmeticById,
  getCosmeticsForSlot,
  isCosmeticOnSale,
  type AvatarLoadout,
  type CosmeticItemDef,
  type CosmeticSlot,
} from '../cosmetics';
import { getTrustedNow } from '../events';
import type { EmbroideryGalleryStore } from '../gallery';
import { formatNumber, t } from '../i18n';
import { extractInitials } from '../leaderboard';
import { generateRandomPlayerName } from '../playerName';
import { createCosmeticSwatch, createPearlAvatar } from './avatar';

export interface BoutiqueSheetHostCallbacks {
  getHapticsEnabled(): boolean;
  onProfileChanged(): void;
  onVisibilityChanged(): void;
}

/**
 * Owns #overlay-boutique: Live Pearl Avatar studio, Leaderboard Row preview,
 * inline Player Name editor, Try-On preview, and Star Shop purchases.
 */
export class BoutiqueSheetController {
  readonly root = document.getElementById('overlay-boutique');
  private readonly closeBtn = document.getElementById('btn-close-boutique');
  private readonly walletPillEl = document.getElementById('boutique-wallet-pill');
  private readonly stageAvatarEl = document.getElementById('boutique-stage-avatar');
  private readonly nameDisplayEl = document.getElementById('boutique-name-display');
  private readonly editNameBtn = document.getElementById('btn-boutique-edit-name');
  private readonly nameForm = document.getElementById('boutique-name-form') as HTMLFormElement | null;
  private readonly nameInput = document.getElementById('input-boutique-player-name') as HTMLInputElement | null;
  private readonly rerollBtn = document.getElementById('btn-boutique-name-reroll');
  private readonly walletMetaEl = document.getElementById('boutique-wallet-meta');
  private readonly walletBreakdownEl = document.getElementById('boutique-wallet-breakdown');
  private readonly rowPreviewEl = document.getElementById('boutique-row-preview');
  private readonly actionTitleEl = document.getElementById('boutique-action-title');
  private readonly actionDescEl = document.getElementById('boutique-action-desc');
  private readonly resetPreviewBtn = document.getElementById('btn-boutique-reset-preview');
  private readonly buyBtn = document.getElementById('btn-boutique-buy') as HTMLButtonElement | null;
  private readonly statusPillEl = document.getElementById('boutique-status-pill');
  private readonly tabBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-boutique-tab]'));
  private readonly gridEl = document.getElementById('boutique-grid');

  private activeTab: CosmeticSlot = 'skin';
  private previewLoadout: AvatarLoadout;
  private selectedItemId: string;
  private pulseTimer: number | null = null;

  constructor(
    private readonly gallery: EmbroideryGalleryStore,
    private readonly soundscape: ProceduralSoundscape,
    private readonly host: BoutiqueSheetHostCallbacks,
  ) {
    this.previewLoadout = this.gallery.getAvatarLoadout();
    this.selectedItemId = this.previewLoadout.skin;

    this.closeBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.close();
    });

    this.editNameBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      const showing = this.nameForm?.classList.contains('hidden') ?? true;
      this.toggleNameEditor(showing);
    });

    this.nameInput?.addEventListener('blur', () => {
      window.scrollTo(0, 0);
    });

    this.rerollBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      const next = generateRandomPlayerName();
      if (this.nameInput) {
        this.nameInput.value = next;
      }
      this.gallery.setPlayerName(next);
      this.render();
      this.host.onProfileChanged();
    });

    this.nameForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.gallery.setPlayerName(this.nameInput?.value ?? '');
      this.toggleNameEditor(false);
      this.render();
      this.host.onProfileChanged();
    });

    for (const btn of this.tabBtns) {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.boutiqueTab as CosmeticSlot | undefined;
        if (!slot || (slot !== 'skin' && slot !== 'frame' && slot !== 'emblem')) return;
        this.soundscape.unlock();
        this.soundscape.playUiTap(this.host.getHapticsEnabled());
        this.activeTab = slot;
        this.selectedItemId = this.previewLoadout[slot];
        this.render();
      });
    }

    this.resetPreviewBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.previewLoadout = this.gallery.getAvatarLoadout();
      this.selectedItemId = this.previewLoadout[this.activeTab];
      this.render();
    });

    this.buyBtn?.addEventListener('click', () => {
      const item = getCosmeticById(this.selectedItemId);
      if (!item) return;
      this.soundscape.unlock();
      const res = this.gallery.purchaseCosmetic(item.id);
      if (res.ok) {
        this.soundscape.playPurchaseChime(this.host.getHapticsEnabled());
        this.previewLoadout = {
          ...this.previewLoadout,
          [item.slot]: item.id,
        };
        this.triggerStagePulse();
        this.host.onProfileChanged();
      } else {
        this.soundscape.playUiTap(this.host.getHapticsEnabled());
      }
      this.render();
    });
  }

  isOpen(): boolean {
    return Boolean(this.root && !this.root.classList.contains('hidden'));
  }

  open(): void {
    this.previewLoadout = this.gallery.getAvatarLoadout();
    this.selectedItemId = this.previewLoadout[this.activeTab];
    this.toggleNameEditor(false);
    this.render();
    if (this.root) {
      this.root.classList.remove('hidden');
      this.root.scrollTop = 0;
    }
    this.host.onVisibilityChanged();
  }

  close(): void {
    if (!this.isOpen()) return;
    this.toggleNameEditor(false);
    this.root?.classList.add('hidden');
    this.host.onVisibilityChanged();
  }

  refresh(): void {
    if (!this.isOpen()) return;
    const equipped = this.gallery.getAvatarLoadout();
    // Keep any active locked try-on intact while syncing newly owned/equipped slots
    this.previewLoadout = {
      skin: this.gallery.ownsCosmetic(this.previewLoadout.skin) ? equipped.skin : this.previewLoadout.skin,
      frame: this.gallery.ownsCosmetic(this.previewLoadout.frame) ? equipped.frame : this.previewLoadout.frame,
      emblem: this.gallery.ownsCosmetic(this.previewLoadout.emblem) ? equipped.emblem : this.previewLoadout.emblem,
    };
    this.render();
  }

  private toggleNameEditor(show: boolean): void {
    if (!this.nameForm) return;
    this.nameForm.classList.toggle('hidden', !show);
    if (show && this.nameInput) {
      this.nameInput.value = this.gallery.getPlayerName();
      requestAnimationFrame(() => {
        this.nameInput?.focus();
        this.nameInput?.select();
      });
    }
  }

  private triggerStagePulse(): void {
    if (!this.stageAvatarEl) return;
    this.stageAvatarEl.classList.remove('is-purchased');
    void this.stageAvatarEl.offsetWidth;
    this.stageAvatarEl.classList.add('is-purchased');
    if (this.pulseTimer !== null) {
      window.clearTimeout(this.pulseTimer);
    }
    this.pulseTimer = window.setTimeout(() => {
      this.stageAvatarEl?.classList.remove('is-purchased');
      this.pulseTimer = null;
    }, 620);
  }

  private render(): void {
    const wallet = this.gallery.getStarWallet();
    const ownedIds = this.gallery.getOwnedCosmetics();
    const equipped = this.gallery.getAvatarLoadout();
    const playerName = this.gallery.getPlayerName();
    const initials = extractInitials(playerName);
    const now = getTrustedNow();

    if (this.walletPillEl) {
      this.walletPillEl.textContent = `★ ${formatNumber(wallet.available)}`;
    }
    if (this.nameDisplayEl) {
      this.nameDisplayEl.textContent = playerName;
    }
    if (this.walletMetaEl) {
      this.walletMetaEl.textContent = t('boutique.walletTotal', {
        earned: formatNumber(wallet.earned),
        owned: ownedIds.length,
        total: COSMETIC_CATALOG_STATS.unlockableCount,
      });
    }
    if (this.walletBreakdownEl) {
      this.walletBreakdownEl.textContent = t('boutique.walletBreakdown', {
        campaign: formatNumber(wallet.breakdown.campaign),
        events: formatNumber(wallet.breakdown.events),
        daily: formatNumber(wallet.breakdown.daily),
      });
    }

    // Large Studio Avatar
    if (this.stageAvatarEl) {
      this.stageAvatarEl.innerHTML = '';
      this.stageAvatarEl.append(
        createPearlAvatar({
          initials,
          avatarColor: getAvatarColorForSkin(this.previewLoadout.skin),
          avatarSkin: this.previewLoadout.skin,
          avatarFrame: this.previewLoadout.frame,
          avatarEmblem: this.previewLoadout.emblem,
          size: 'xl',
        }),
      );
    }

    // Mini Leaderboard Row Preview
    if (this.rowPreviewEl) {
      this.rowPreviewEl.innerHTML = '';
      const row = document.createElement('div');
      row.className = 'lb-row is-you boutique-sample-row';

      const rankEl = document.createElement('span');
      rankEl.className = 'lb-row-rank';
      rankEl.textContent = '#1';

      const avatar = createPearlAvatar({
        initials,
        avatarColor: getAvatarColorForSkin(this.previewLoadout.skin),
        avatarSkin: this.previewLoadout.skin,
        avatarFrame: this.previewLoadout.frame,
        avatarEmblem: this.previewLoadout.emblem,
        size: 'sm',
      });

      const info = document.createElement('div');
      info.className = 'lb-row-info';
      const nameLine = document.createElement('div');
      nameLine.className = 'lb-row-name-line';
      const nameEl = document.createElement('strong');
      nameEl.className = 'lb-row-name';
      nameEl.textContent = playerName;
      const youTag = document.createElement('span');
      youTag.className = 'lb-you-pill';
      youTag.textContent = t('common.youTag');
      nameLine.append(nameEl, youTag);

      const metaEl = document.createElement('span');
      metaEl.className = 'lb-row-meta';
      metaEl.textContent = t('lb.rowMeta', { stars: '★★★', streak: 12, clean: 100 });
      info.append(nameLine, metaEl);

      const scoreEl = document.createElement('span');
      scoreEl.className = 'lb-row-score';
      scoreEl.textContent = t('boutique.sampleScore');

      row.append(rankEl, avatar, info, scoreEl);
      this.rowPreviewEl.append(row);
    }

    // Tabs with owned/total counters
    for (const btn of this.tabBtns) {
      const slot = btn.dataset.boutiqueTab as CosmeticSlot;
      const list = getCosmeticsForSlot(slot);
      const ownedInSlot = list.filter((c) => c.price === 0 || ownedIds.includes(c.id)).length;
      const label =
        slot === 'skin'
          ? t('boutique.tabSkins')
          : slot === 'frame'
            ? t('boutique.tabFrames')
            : t('boutique.tabEmblems');
      btn.textContent = `${label} (${ownedInSlot}/${list.length})`;
      const active = slot === this.activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }

    // Selected Item Action Bar
    const selectedItem =
      getCosmeticById(this.selectedItemId) ??
      getCosmeticById(this.previewLoadout[this.activeTab]) ??
      ALL_COSMETICS[0];

    const isPreviewingUnsaved =
      this.previewLoadout.skin !== equipped.skin ||
      this.previewLoadout.frame !== equipped.frame ||
      this.previewLoadout.emblem !== equipped.emblem;

    if (this.resetPreviewBtn) {
      this.resetPreviewBtn.classList.toggle('hidden', !isPreviewingUnsaved);
      this.resetPreviewBtn.textContent = t('boutique.resetPreview');
    }

    if (selectedItem) {
      if (this.actionTitleEl) {
        this.actionTitleEl.textContent = t(selectedItem.nameKey as Parameters<typeof t>[0]);
      }
      if (this.actionDescEl) {
        this.actionDescEl.textContent = t(selectedItem.descKey as Parameters<typeof t>[0]);
      }

      const owned = this.gallery.ownsCosmetic(selectedItem.id);
      const isEquipped = equipped[selectedItem.slot] === selectedItem.id;

      if (owned) {
        this.buyBtn?.classList.add('hidden');
        if (this.statusPillEl) {
          this.statusPillEl.classList.remove('hidden', 'is-locked');
          this.statusPillEl.classList.add('is-equipped');
          this.statusPillEl.textContent = isEquipped ? t('boutique.equipped') : t('boutique.owned');
        }
      } else {
        this.statusPillEl?.classList.add('hidden');
        if (this.buyBtn) {
          this.buyBtn.classList.remove('hidden');
          const onSale = isCosmeticOnSale(selectedItem, now);
          const canAfford = onSale && wallet.available >= selectedItem.price;
          this.buyBtn.disabled = !canAfford;
          this.buyBtn.classList.toggle('is-affordable', canAfford);
          this.buyBtn.textContent = !onSale
            ? t('boutique.backInDecember')
            : canAfford
              ? t('boutique.buyBtn', { cost: formatNumber(selectedItem.price) })
              : t('boutique.needMore', { missing: formatNumber(selectedItem.price - wallet.available) });
        }
      }
    }

    // Render 3-Column Cosmetic Grid
    if (!this.gridEl) return;
    this.gridEl.innerHTML = '';
    const items = getCosmeticsForSlot(this.activeTab);
    const frag = document.createDocumentFragment();
    for (const item of items) {
      frag.append(this.createCosmeticCard(item, initials, equipped, wallet.available, now));
    }
    this.gridEl.append(frag);
  }

  private createCosmeticCard(
    item: CosmeticItemDef,
    initials: string,
    equipped: AvatarLoadout,
    availableStars: number,
    now: Date,
  ): HTMLButtonElement {
    const owned = this.gallery.ownsCosmetic(item.id);
    const isEquipped = equipped[item.slot] === item.id;
    const isPreviewing = this.previewLoadout[item.slot] === item.id && !isEquipped;
    const isSelected = this.selectedItemId === item.id;
    const onSale = isCosmeticOnSale(item, now);
    const canAfford = !owned && onSale && availableStars >= item.price;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = [
      'boutique-card',
      `tier-${item.tier}`,
      isEquipped ? 'is-equipped' : '',
      isPreviewing ? 'is-previewing' : '',
      isSelected ? 'is-selected' : '',
      !owned ? 'is-locked' : '',
      canAfford ? 'is-affordable' : '',
      !owned && !onSale ? 'is-off-season' : '',
    ]
      .filter(Boolean)
      .join(' ');
    card.dataset.cosmeticId = item.id;

    const swatchWrap = document.createElement('div');
    swatchWrap.className = 'boutique-card-swatch';
    swatchWrap.append(createCosmeticSwatch(item, initials, this.previewLoadout.skin));

    const nameEl = document.createElement('span');
    nameEl.className = 'boutique-card-name';
    nameEl.textContent = t(item.nameKey as Parameters<typeof t>[0]);

    const badgeEl = document.createElement('span');
    badgeEl.className = 'boutique-card-badge';
    if (isEquipped) {
      badgeEl.classList.add('is-active');
      badgeEl.textContent = `✓ ${t('boutique.equipped')}`;
    } else if (isPreviewing) {
      badgeEl.classList.add('is-preview');
      badgeEl.textContent = `${t('boutique.previewing')} · ★ ${item.price}`;
    } else if (owned) {
      badgeEl.classList.add('is-owned');
      badgeEl.textContent = item.price === 0 ? t('boutique.free') : t('boutique.owned');
    } else if (!onSale) {
      badgeEl.classList.add('is-off-season');
      badgeEl.textContent = t('boutique.seasonalOffBadge');
    } else {
      badgeEl.classList.add(canAfford ? 'is-afford' : 'is-price');
      // Seasonal drops wear a snowflake so the limited December window reads at a glance
      badgeEl.textContent = item.seasonMonth !== undefined ? `❄ ★ ${item.price}` : `★ ${item.price}`;
    }

    card.append(swatchWrap, nameEl, badgeEl);
    card.addEventListener('click', () => {
      this.soundscape.unlock();
      this.selectedItemId = item.id;
      if (this.gallery.ownsCosmetic(item.id)) {
        this.gallery.equipCosmetic(item.id);
        this.previewLoadout = {
          ...this.previewLoadout,
          [item.slot]: item.id,
        };
        this.soundscape.playEquipChime(this.host.getHapticsEnabled());
        this.host.onProfileChanged();
      } else {
        this.previewLoadout = {
          ...this.previewLoadout,
          [item.slot]: item.id,
        };
        this.soundscape.playUiTap(this.host.getHapticsEnabled());
      }
      this.render();
    });

    return card;
  }
}
