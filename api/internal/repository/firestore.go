package repository

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"ayfa-api/internal/domain"
)

const firestoreCacheTTL = 2 * time.Minute

type cachedUser struct {
	user      domain.User
	expiresAt time.Time
}

type cachedFamily struct {
	fam       domain.Family
	expiresAt time.Time
}

// FirestoreStore implements Store using Cloud Firestore.
// Wallet balances and transactions are updated atomically inside Firestore transactions.
type FirestoreStore struct {
	client      *firestore.Client
	subMu       sync.RWMutex
	subs        map[string]map[chan domain.SyncEvent]struct{}
	cacheMu     sync.RWMutex
	userCache   map[string]cachedUser
	familyCache map[string]cachedFamily
	memberCache map[string]time.Time
}

func NewFirestoreStore(client *firestore.Client) *FirestoreStore {
	return &FirestoreStore{
		client:      client,
		subs:        make(map[string]map[chan domain.SyncEvent]struct{}),
		userCache:   make(map[string]cachedUser),
		familyCache: make(map[string]cachedFamily),
		memberCache: make(map[string]time.Time),
	}
}

func (s *FirestoreStore) famCol(familyID, sub string) *firestore.CollectionRef {
	return s.client.Collection("families").Doc(familyID).Collection(sub)
}

func (s *FirestoreStore) publish(familyID, collection, action string, actor *domain.Member, summary string) {
	actorUID, actorName := "", "Sistem"
	if actor != nil {
		actorUID = actor.UID
		actorName = actor.DisplayName
	}
	evt := domain.SyncEvent{
		FamilyID:   familyID,
		Collection: collection,
		Action:     action,
		ActorUID:   actorUID,
		ActorName:  actorName,
		Summary:    summary,
		Timestamp:  time.Now(),
	}
	s.subMu.RLock()
	defer s.subMu.RUnlock()
	for ch := range s.subs[familyID] {
		select {
		case ch <- evt:
		default:
		}
	}
}

func (s *FirestoreStore) Subscribe(familyID string) (<-chan domain.SyncEvent, func()) {
	ch := make(chan domain.SyncEvent, 32)
	s.subMu.Lock()
	if s.subs[familyID] == nil {
		s.subs[familyID] = make(map[chan domain.SyncEvent]struct{})
	}
	s.subs[familyID][ch] = struct{}{}
	s.subMu.Unlock()
	return ch, func() {
		s.subMu.Lock()
		if m, ok := s.subs[familyID]; ok {
			delete(m, ch)
			close(ch)
		}
		s.subMu.Unlock()
	}
}

func mapNotFound(err error) error {
	if status.Code(err) == codes.NotFound {
		return ErrNotFound
	}
	return err
}

func listAll[T any](ctx context.Context, col *firestore.CollectionRef) ([]T, error) {
	iter := col.Documents(ctx)
	defer iter.Stop()
	out := make([]T, 0)
	for {
		doc, err := iter.Next()
		if err == iterator.Done {
			break
		}
		if err != nil {
			return nil, err
		}
		var item T
		if err := doc.DataTo(&item); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, nil
}

// --- Users ---

func (s *FirestoreStore) GetUser(ctx context.Context, uid string) (*domain.User, error) {
	s.cacheMu.RLock()
	if ce, ok := s.userCache[uid]; ok && time.Now().Before(ce.expiresAt) {
		cp := ce.user
		s.cacheMu.RUnlock()
		return &cp, nil
	}
	s.cacheMu.RUnlock()

	snap, err := s.client.Collection("users").Doc(uid).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var u domain.User
	if err := snap.DataTo(&u); err != nil {
		return nil, err
	}
	u.HasPIN = u.PINHash != ""
	u.HasPassword = u.PasswordHash != ""
	s.cacheMu.Lock()
	s.userCache[uid] = cachedUser{user: u, expiresAt: time.Now().Add(firestoreCacheTTL)}
	s.cacheMu.Unlock()
	return &u, nil
}

func (s *FirestoreStore) GetUserByEmail(ctx context.Context, email string) (*domain.User, error) {
	iter := s.client.Collection("users").Where("email", "==", strings.ToLower(strings.TrimSpace(email))).Limit(1).Documents(ctx)
	defer iter.Stop()
	doc, err := iter.Next()
	if err == iterator.Done {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var u domain.User
	if err := doc.DataTo(&u); err != nil {
		return nil, err
	}
	u.HasPIN = u.PINHash != ""
	u.HasPassword = u.PasswordHash != ""
	return &u, nil
}

func (s *FirestoreStore) SaveUser(ctx context.Context, user *domain.User) error {
	_, err := s.client.Collection("users").Doc(user.UID).Set(ctx, user)
	if err == nil {
		u := *user
		u.HasPIN = u.PINHash != ""
		u.HasPassword = u.PasswordHash != ""
		s.cacheMu.Lock()
		s.userCache[user.UID] = cachedUser{user: u, expiresAt: time.Now().Add(firestoreCacheTTL)}
		s.cacheMu.Unlock()
	}
	return err
}

func (s *FirestoreStore) ListDevUsers(_ context.Context) ([]domain.User, error) {
	return nil, ErrForbidden
}

// --- Families, Members & Invites ---

func (s *FirestoreStore) CreateFamily(ctx context.Context, fam *domain.Family, founder *domain.Member) error {
	err := s.client.RunTransaction(ctx, func(ctx context.Context, tx *firestore.Transaction) error {
		famRef := s.client.Collection("families").Doc(fam.ID)
		memRef := famRef.Collection("members").Doc(founder.UID)
		userRef := s.client.Collection("users").Doc(founder.UID)
		if err := tx.Set(famRef, fam); err != nil {
			return err
		}
		if err := tx.Set(memRef, founder); err != nil {
			return err
		}
		return tx.Update(userRef, []firestore.Update{{Path: "familyId", Value: fam.ID}})
	})
	if err == nil {
		now := time.Now()
		s.cacheMu.Lock()
		s.familyCache[fam.ID] = cachedFamily{fam: *fam, expiresAt: now.Add(firestoreCacheTTL)}
		s.memberCache[fam.ID+":"+founder.UID] = now.Add(firestoreCacheTTL)
		delete(s.userCache, founder.UID)
		s.cacheMu.Unlock()
	}
	return err
}

func (s *FirestoreStore) GetFamily(ctx context.Context, familyID string) (*domain.Family, error) {
	s.cacheMu.RLock()
	if ce, ok := s.familyCache[familyID]; ok && time.Now().Before(ce.expiresAt) {
		cp := ce.fam
		s.cacheMu.RUnlock()
		return &cp, nil
	}
	s.cacheMu.RUnlock()

	snap, err := s.client.Collection("families").Doc(familyID).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var fam domain.Family
	if err := snap.DataTo(&fam); err != nil {
		return nil, err
	}
	s.cacheMu.Lock()
	s.familyCache[familyID] = cachedFamily{fam: fam, expiresAt: time.Now().Add(firestoreCacheTTL)}
	s.cacheMu.Unlock()
	return &fam, nil
}

func (s *FirestoreStore) ListAllFamilyIDs(ctx context.Context) ([]string, error) {
	iter := s.client.Collection("families").Documents(ctx)
	defer iter.Stop()
	ids := make([]string, 0)
	for {
		doc, err := iter.Next()
		if err == iterator.Done {
			break
		}
		if err != nil {
			return nil, err
		}
		ids = append(ids, doc.Ref.ID)
	}
	return ids, nil
}

func (s *FirestoreStore) UpdateFamily(ctx context.Context, fam *domain.Family) error {
	_, err := s.client.Collection("families").Doc(fam.ID).Set(ctx, fam)
	if err == nil {
		s.cacheMu.Lock()
		s.familyCache[fam.ID] = cachedFamily{fam: *fam, expiresAt: time.Now().Add(firestoreCacheTTL)}
		s.cacheMu.Unlock()
		s.publish(fam.ID, "settings", "update", nil, "Pengaturan keluarga diperbarui")
	}
	return err
}

func (s *FirestoreStore) IsFamilyMember(ctx context.Context, familyID, uid string) (bool, error) {
	key := familyID + ":" + uid
	s.cacheMu.RLock()
	if exp, ok := s.memberCache[key]; ok && time.Now().Before(exp) {
		s.cacheMu.RUnlock()
		return true, nil
	}
	s.cacheMu.RUnlock()

	snap, err := s.famCol(familyID, "members").Doc(uid).Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return false, nil
		}
		return false, err
	}
	exists := snap.Exists()
	if exists {
		s.cacheMu.Lock()
		s.memberCache[key] = time.Now().Add(firestoreCacheTTL)
		s.cacheMu.Unlock()
	}
	return exists, nil
}

func (s *FirestoreStore) ListMembers(ctx context.Context, familyID string) ([]domain.Member, error) {
	return listAll[domain.Member](ctx, s.famCol(familyID, "members"))
}

func (s *FirestoreStore) AddMember(ctx context.Context, familyID string, m *domain.Member) error {
	err := s.client.RunTransaction(ctx, func(ctx context.Context, tx *firestore.Transaction) error {
		if err := tx.Set(s.famCol(familyID, "members").Doc(m.UID), m); err != nil {
			return err
		}
		return tx.Set(s.client.Collection("users").Doc(m.UID), map[string]any{"familyId": familyID}, firestore.MergeAll)
	})
	if err == nil {
		s.cacheMu.Lock()
		s.memberCache[familyID+":"+m.UID] = time.Now().Add(firestoreCacheTTL)
		delete(s.userCache, m.UID)
		s.cacheMu.Unlock()
		s.publish(familyID, "members", "create", m, fmt.Sprintf("%s bergabung ke ruang keluarga", m.DisplayName))
	}
	return err
}

func (s *FirestoreStore) UpdateMemberProfile(ctx context.Context, familyID, uid, displayName, role, avatarURL string) error {
	_, err := s.famCol(familyID, "members").Doc(uid).Update(ctx, []firestore.Update{
		{Path: "displayName", Value: displayName},
		{Path: "role", Value: role},
		{Path: "avatarUrl", Value: avatarURL},
	})
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return nil
		}
		return err
	}
	s.cacheMu.Lock()
	delete(s.userCache, uid)
	s.cacheMu.Unlock()
	s.publish(familyID, "members", "update", &domain.Member{
		UID:         uid,
		DisplayName: displayName,
		Role:        role,
		AvatarURL:   avatarURL,
	}, fmt.Sprintf("Profil %s diperbarui", displayName))
	return nil
}

func (s *FirestoreStore) CreateInvite(ctx context.Context, familyID string, inv *domain.Invite) error {
	norm := strings.ToUpper(strings.TrimSpace(inv.Code))
	inv.Code = norm
	if _, err := s.famCol(familyID, "invites").Doc(inv.ID).Set(ctx, inv); err != nil {
		return err
	}
	// Top-level O(1) lookup doc avoids Firestore CollectionGroup single-field index requirement.
	_, err := s.client.Collection("inviteCodes").Doc(norm).Set(ctx, map[string]any{
		"familyId":  familyID,
		"inviteId":  inv.ID,
		"code":      norm,
		"createdAt": inv.CreatedAt,
	})
	return err
}

func (s *FirestoreStore) ListInvites(ctx context.Context, familyID string) ([]domain.Invite, error) {
	return listAll[domain.Invite](ctx, s.famCol(familyID, "invites"))
}

func (s *FirestoreStore) FindInviteByCode(ctx context.Context, code string) (*domain.Invite, error) {
	norm := strings.ToUpper(strings.TrimSpace(code))
	if norm == "" {
		return nil, ErrNotFound
	}

	// Step A: O(1) lookup in top-level inviteCodes collection (no index required).
	idxSnap, err := s.client.Collection("inviteCodes").Doc(norm).Get(ctx)
	if err == nil && idxSnap.Exists() {
		var ptr struct {
			FamilyID string `firestore:"familyId"`
			InviteID string `firestore:"inviteId"`
		}
		if err := idxSnap.DataTo(&ptr); err == nil && ptr.FamilyID != "" && ptr.InviteID != "" {
			invSnap, err := s.famCol(ptr.FamilyID, "invites").Doc(ptr.InviteID).Get(ctx)
			if err == nil && invSnap.Exists() {
				var inv domain.Invite
				if err := invSnap.DataTo(&inv); err == nil {
					return &inv, nil
				}
			}
		}
	} else if err != nil && status.Code(err) != codes.NotFound {
		return nil, err
	}

	// Step B: Backward-compatible scan per family using built-in single-field collection index (no CollectionGroup index needed).
	famIter := s.client.Collection("families").Documents(ctx)
	defer famIter.Stop()
	for {
		famDoc, err := famIter.Next()
		if err == iterator.Done {
			break
		}
		if err != nil {
			return nil, err
		}
		invIter := s.famCol(famDoc.Ref.ID, "invites").Where("code", "==", norm).Limit(1).Documents(ctx)
		invDoc, iErr := invIter.Next()
		invIter.Stop()
		if iErr == iterator.Done {
			continue
		}
		if iErr != nil {
			return nil, iErr
		}
		var inv domain.Invite
		if err := invDoc.DataTo(&inv); err != nil {
			return nil, err
		}
		// Best-effort backfill into inviteCodes for instant future lookups.
		_, _ = s.client.Collection("inviteCodes").Doc(norm).Set(ctx, map[string]any{
			"familyId":  inv.FamilyID,
			"inviteId":  inv.ID,
			"code":      norm,
			"createdAt": inv.CreatedAt,
		})
		return &inv, nil
	}

	return nil, ErrNotFound
}

func (s *FirestoreStore) UpdateInvite(ctx context.Context, familyID string, inv *domain.Invite) error {
	_, err := s.famCol(familyID, "invites").Doc(inv.ID).Set(ctx, inv)
	return err
}

// --- Wallets ---

func (s *FirestoreStore) ListWallets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Wallet, error) {
	items, err := listAll[domain.Wallet](ctx, s.famCol(familyID, "wallets"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Wallet, 0, len(items))
	for _, w := range items {
		if !includeDeleted && w.DeletedAt != nil {
			continue
		}
		w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
		out = append(out, w)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (s *FirestoreStore) GetWallet(ctx context.Context, familyID, id string) (*domain.Wallet, error) {
	snap, err := s.famCol(familyID, "wallets").Doc(id).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var w domain.Wallet
	if err := snap.DataTo(&w); err != nil {
		return nil, err
	}
	w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
	return &w, nil
}

func (s *FirestoreStore) SaveWallet(ctx context.Context, familyID string, w *domain.Wallet, actor *domain.Member, action string) error {
	w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
	_, err := s.famCol(familyID, "wallets").Doc(w.ID).Set(ctx, w)
	if err == nil {
		s.publish(familyID, "wallets", action, actor, fmt.Sprintf("Wallet %s (%s)", w.Name, action))
	}
	return err
}

// --- Transactions (Firestore Transactions) ---

func (s *FirestoreStore) ListTransactions(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Transaction, error) {
	items, err := listAll[domain.Transaction](ctx, s.famCol(familyID, "transactions"))
	if err != nil {
		return nil, err
	}
	wallets, _ := s.ListWallets(ctx, familyID, true)
	wNames := make(map[string]string, len(wallets))
	for _, w := range wallets {
		wNames[w.ID] = w.Name
	}
	out := make([]domain.Transaction, 0, len(items))
	for _, tx := range items {
		if !includeDeleted && tx.DeletedAt != nil {
			continue
		}
		tx.WalletName = wNames[tx.WalletID]
		if tx.ToWalletID != "" {
			tx.ToWalletName = wNames[tx.ToWalletID]
		}
		out = append(out, tx)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Date == out[j].Date {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].Date > out[j].Date
	})
	return out, nil
}

func (s *FirestoreStore) FindTransactionByClientTxID(ctx context.Context, familyID, clientTxID string) (*domain.Transaction, error) {
	if clientTxID == "" {
		return nil, ErrNotFound
	}
	iter := s.famCol(familyID, "transactions").Where("clientTxId", "==", clientTxID).Limit(1).Documents(ctx)
	defer iter.Stop()
	doc, err := iter.Next()
	if err == iterator.Done {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var tx domain.Transaction
	if err := doc.DataTo(&tx); err != nil {
		return nil, err
	}
	return &tx, nil
}

func (s *FirestoreStore) CreateTransactionAtomic(ctx context.Context, familyID string, newTx *domain.Transaction, actor *domain.Member) (*domain.Transaction, bool, error) {
	if newTx.ClientTxID != "" {
		if existing, err := s.FindTransactionByClientTxID(ctx, familyID, newTx.ClientTxID); err == nil {
			return existing, true, nil
		}
	}
	err := s.client.RunTransaction(ctx, func(ctx context.Context, ftx *firestore.Transaction) error {
		wRef := s.famCol(familyID, "wallets").Doc(newTx.WalletID)
		wSnap, err := ftx.Get(wRef)
		if err != nil {
			return mapNotFound(err)
		}
		var w domain.Wallet
		if err := wSnap.DataTo(&w); err != nil {
			return err
		}
		if w.DeletedAt != nil {
			return ErrNotFound
		}
		newTx.Currency = w.Currency
		newTx.AmountIDR = domain.ComputeBalanceIDR(newTx.Amount, w.Currency, w.RateToIDR)
		newTx.WalletName = w.Name

		now := time.Now()
		switch newTx.Type {
		case "income":
			w.Balance += newTx.Amount
		case "expense":
			w.Balance -= newTx.Amount
		case "transfer":
			twRef := s.famCol(familyID, "wallets").Doc(newTx.ToWalletID)
			twSnap, err := ftx.Get(twRef)
			if err != nil {
				return mapNotFound(err)
			}
			var tw domain.Wallet
			if err := twSnap.DataTo(&tw); err != nil {
				return err
			}
			if tw.DeletedAt != nil {
				return ErrNotFound
			}
			newTx.ToWalletName = tw.Name
			w.Balance -= newTx.Amount
			credit := newTx.Amount
			if tw.Currency != w.Currency {
				if tw.Currency == "IDR" {
					credit = newTx.AmountIDR
				} else if tw.RateToIDR > 0 {
					credit = (newTx.AmountIDR * 100) / tw.RateToIDR
				}
			}
			tw.Balance += credit
			tw.BalanceIDR = domain.ComputeBalanceIDR(tw.Balance, tw.Currency, tw.RateToIDR)
			tw.UpdatedAt = now
			if err := ftx.Set(twRef, &tw); err != nil {
				return err
			}
		default:
			return fmt.Errorf("tipe transaksi tidak valid: %s", newTx.Type)
		}
		w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
		w.UpdatedAt = now
		if err := ftx.Set(wRef, &w); err != nil {
			return err
		}
		return ftx.Set(s.famCol(familyID, "transactions").Doc(newTx.ID), newTx)
	})
	if err != nil {
		return nil, false, err
	}
	s.publish(familyID, "transactions", "create", actor, fmt.Sprintf("%s mencatat %s", newTx.CreatedByName, newTx.Category))
	return newTx, false, nil
}

func (s *FirestoreStore) UpdateTransactionAtomic(ctx context.Context, familyID string, updated *domain.Transaction, actor *domain.Member) (*domain.Transaction, error) {
	var result domain.Transaction
	err := s.client.RunTransaction(ctx, func(ctx context.Context, ftx *firestore.Transaction) error {
		txRef := s.famCol(familyID, "transactions").Doc(updated.ID)
		txSnap, err := ftx.Get(txRef)
		if err != nil {
			return mapNotFound(err)
		}
		var oldTx domain.Transaction
		if err := txSnap.DataTo(&oldTx); err != nil {
			return err
		}
		if oldTx.DeletedAt != nil {
			return ErrNotFound
		}

		// Collect all unique wallet IDs and read ALL before any writes (Firestore transaction rule).
		walletIDs := make([]string, 0, 4)
		seen := make(map[string]bool, 4)
		for _, wid := range []string{oldTx.WalletID, oldTx.ToWalletID, updated.WalletID, updated.ToWalletID} {
			if wid != "" && !seen[wid] {
				seen[wid] = true
				walletIDs = append(walletIDs, wid)
			}
		}
		wallets := make(map[string]*domain.Wallet, len(walletIDs))
		for _, wid := range walletIDs {
			snap, err := ftx.Get(s.famCol(familyID, "wallets").Doc(wid))
			if err != nil {
				return mapNotFound(err)
			}
			var w domain.Wallet
			if err := snap.DataTo(&w); err != nil {
				return err
			}
			wallets[wid] = &w
		}

		now := time.Now()
		// 1. Reverse old transaction balance impact
		oldW := wallets[oldTx.WalletID]
		switch oldTx.Type {
		case "income":
			oldW.Balance -= oldTx.Amount
		case "expense":
			oldW.Balance += oldTx.Amount
		case "transfer":
			oldW.Balance += oldTx.Amount
			if oldTW, ok := wallets[oldTx.ToWalletID]; ok {
				credit := oldTx.Amount
				if oldTW.Currency != oldW.Currency {
					if oldTW.Currency == "IDR" {
						credit = oldTx.AmountIDR
					} else if oldTW.RateToIDR > 0 {
						credit = (oldTx.AmountIDR * 100) / oldTW.RateToIDR
					}
				}
				oldTW.Balance -= credit
			}
		}

		// 2. Apply new transaction balance impact
		newW, ok := wallets[updated.WalletID]
		if !ok || newW.DeletedAt != nil {
			return ErrNotFound
		}
		res := *updated
		res.ClientTxID = oldTx.ClientTxID
		res.CreatedBy = oldTx.CreatedBy
		res.CreatedByName = oldTx.CreatedByName
		res.CreatedAt = oldTx.CreatedAt
		if res.RawText == "" {
			res.RawText = oldTx.RawText
		}
		if res.ReceiptRef == "" {
			res.ReceiptRef = oldTx.ReceiptRef
		}
		res.Currency = newW.Currency
		res.AmountIDR = domain.ComputeBalanceIDR(res.Amount, newW.Currency, newW.RateToIDR)
		res.WalletName = newW.Name
		switch res.Type {
		case "income":
			newW.Balance += res.Amount
			res.ToWalletID = ""
			res.ToWalletName = ""
		case "expense":
			newW.Balance -= res.Amount
			res.ToWalletID = ""
			res.ToWalletName = ""
		case "transfer":
			newTW, ok := wallets[res.ToWalletID]
			if !ok || newTW.DeletedAt != nil {
				return ErrNotFound
			}
			res.ToWalletName = newTW.Name
			newW.Balance -= res.Amount
			credit := res.Amount
			if newTW.Currency != newW.Currency {
				if newTW.Currency == "IDR" {
					credit = res.AmountIDR
				} else if newTW.RateToIDR > 0 {
					credit = (res.AmountIDR * 100) / newTW.RateToIDR
				}
			}
			newTW.Balance += credit
		default:
			return fmt.Errorf("tipe transaksi tidak valid: %s", res.Type)
		}

		// 3. Persist all touched wallets and the updated transaction
		for wid, w := range wallets {
			w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
			w.UpdatedAt = now
			if err := ftx.Set(s.famCol(familyID, "wallets").Doc(wid), w); err != nil {
				return err
			}
		}
		if err := ftx.Set(txRef, &res); err != nil {
			return err
		}
		result = res
		return nil
	})
	if err != nil {
		return nil, err
	}
	s.publish(familyID, "transactions", "update", actor, fmt.Sprintf("Transaksi %s diperbarui", result.Category))
	return &result, nil
}

func (s *FirestoreStore) adjustTxAndWallets(ctx context.Context, familyID, id string, reverse bool, actor *domain.Member) error {
	var category string
	err := s.client.RunTransaction(ctx, func(ctx context.Context, ftx *firestore.Transaction) error {
		txRef := s.famCol(familyID, "transactions").Doc(id)
		txSnap, err := ftx.Get(txRef)
		if err != nil {
			return mapNotFound(err)
		}
		var tr domain.Transaction
		if err := txSnap.DataTo(&tr); err != nil {
			return err
		}
		category = tr.Category
		if reverse && tr.DeletedAt != nil {
			return nil
		}
		if !reverse && tr.DeletedAt == nil {
			return nil
		}
		sign := int64(1)
		if reverse {
			sign = -1
		}
		wRef := s.famCol(familyID, "wallets").Doc(tr.WalletID)
		wSnap, err := ftx.Get(wRef)
		if err != nil {
			return mapNotFound(err)
		}
		var w domain.Wallet
		if err := wSnap.DataTo(&w); err != nil {
			return err
		}
		now := time.Now()
		switch tr.Type {
		case "income":
			w.Balance += sign * tr.Amount
		case "expense":
			w.Balance -= sign * tr.Amount
		case "transfer":
			twRef := s.famCol(familyID, "wallets").Doc(tr.ToWalletID)
			twSnap, err := ftx.Get(twRef)
			if err != nil {
				return mapNotFound(err)
			}
			var tw domain.Wallet
			if err := twSnap.DataTo(&tw); err != nil {
				return err
			}
			w.Balance -= sign * tr.Amount
			credit := tr.Amount
			if tw.Currency != w.Currency {
				if tw.Currency == "IDR" {
					credit = tr.AmountIDR
				} else if tw.RateToIDR > 0 {
					credit = (tr.AmountIDR * 100) / tw.RateToIDR
				}
			}
			tw.Balance += sign * credit
			tw.BalanceIDR = domain.ComputeBalanceIDR(tw.Balance, tw.Currency, tw.RateToIDR)
			tw.UpdatedAt = now
			if err := ftx.Set(twRef, &tw); err != nil {
				return err
			}
		}
		w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
		w.UpdatedAt = now
		if err := ftx.Set(wRef, &w); err != nil {
			return err
		}
		if reverse {
			tr.DeletedAt = &now
		} else {
			tr.DeletedAt = nil
		}
		return ftx.Set(txRef, &tr)
	})
	if err == nil {
		action := "restore"
		if reverse {
			action = "delete"
		}
		s.publish(familyID, "transactions", action, actor, fmt.Sprintf("Transaksi %s diperbarui", category))
	}
	return err
}

func (s *FirestoreStore) SoftDeleteTransactionAtomic(ctx context.Context, familyID, id string, actor *domain.Member) error {
	return s.adjustTxAndWallets(ctx, familyID, id, true, actor)
}

func (s *FirestoreStore) RestoreTransactionAtomic(ctx context.Context, familyID, id string, actor *domain.Member) error {
	return s.adjustTxAndWallets(ctx, familyID, id, false, actor)
}

// --- Remaining Collections ---

func (s *FirestoreStore) ListBudgets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Budget, error) {
	items, err := listAll[domain.Budget](ctx, s.famCol(familyID, "budgets"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Budget, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveBudget(ctx context.Context, familyID string, b *domain.Budget, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "budgets").Doc(b.ID).Set(ctx, b)
	if err == nil {
		s.publish(familyID, "budgets", action, actor, b.Category)
	}
	return err
}

func (s *FirestoreStore) ListBills(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Bill, error) {
	items, err := listAll[domain.Bill](ctx, s.famCol(familyID, "bills"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Bill, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) GetBill(ctx context.Context, familyID, id string) (*domain.Bill, error) {
	snap, err := s.famCol(familyID, "bills").Doc(id).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var b domain.Bill
	if err := snap.DataTo(&b); err != nil {
		return nil, err
	}
	return &b, nil
}
func (s *FirestoreStore) SaveBill(ctx context.Context, familyID string, b *domain.Bill, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "bills").Doc(b.ID).Set(ctx, b)
	if err == nil {
		s.publish(familyID, "bills", action, actor, b.Name)
	}
	return err
}

func (s *FirestoreStore) ListDebts(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Debt, error) {
	items, err := listAll[domain.Debt](ctx, s.famCol(familyID, "debts"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Debt, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) GetDebt(ctx context.Context, familyID, id string) (*domain.Debt, error) {
	snap, err := s.famCol(familyID, "debts").Doc(id).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var d domain.Debt
	if err := snap.DataTo(&d); err != nil {
		return nil, err
	}
	return &d, nil
}
func (s *FirestoreStore) SaveDebt(ctx context.Context, familyID string, d *domain.Debt, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "debts").Doc(d.ID).Set(ctx, d)
	if err == nil {
		s.publish(familyID, "debts", action, actor, d.Name)
	}
	return err
}

func (s *FirestoreStore) ListGoals(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Goal, error) {
	items, err := listAll[domain.Goal](ctx, s.famCol(familyID, "goals"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Goal, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) GetGoal(ctx context.Context, familyID, id string) (*domain.Goal, error) {
	snap, err := s.famCol(familyID, "goals").Doc(id).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var g domain.Goal
	if err := snap.DataTo(&g); err != nil {
		return nil, err
	}
	return &g, nil
}
func (s *FirestoreStore) SaveGoal(ctx context.Context, familyID string, g *domain.Goal, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "goals").Doc(g.ID).Set(ctx, g)
	if err == nil {
		s.publish(familyID, "goals", action, actor, g.Name)
	}
	return err
}

func (s *FirestoreStore) ListAssets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Asset, error) {
	items, err := listAll[domain.Asset](ctx, s.famCol(familyID, "assets"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Asset, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveAsset(ctx context.Context, familyID string, a *domain.Asset, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "assets").Doc(a.ID).Set(ctx, a)
	if err == nil {
		s.publish(familyID, "assets", action, actor, a.Name)
	}
	return err
}

func (s *FirestoreStore) ListEvents(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Event, error) {
	items, err := listAll[domain.Event](ctx, s.famCol(familyID, "events"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Event, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveEvent(ctx context.Context, familyID string, e *domain.Event, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "events").Doc(e.ID).Set(ctx, e)
	if err == nil {
		s.publish(familyID, "events", action, actor, e.Title)
	}
	return err
}

func (s *FirestoreStore) ListTasks(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Task, error) {
	items, err := listAll[domain.Task](ctx, s.famCol(familyID, "tasks"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Task, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveTask(ctx context.Context, familyID string, t *domain.Task, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "tasks").Doc(t.ID).Set(ctx, t)
	if err == nil {
		s.publish(familyID, "tasks", action, actor, t.Title)
	}
	return err
}

func (s *FirestoreStore) ListShoppingItems(ctx context.Context, familyID string, includeDeleted bool) ([]domain.ShoppingItem, error) {
	items, err := listAll[domain.ShoppingItem](ctx, s.famCol(familyID, "shoppingItems"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.ShoppingItem, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveShoppingItem(ctx context.Context, familyID string, it *domain.ShoppingItem, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "shoppingItems").Doc(it.ID).Set(ctx, it)
	if err == nil {
		s.publish(familyID, "shoppingItems", action, actor, it.Name)
	}
	return err
}

func (s *FirestoreStore) ListLinks(ctx context.Context, familyID string, includeDeleted bool) ([]domain.LinkItem, error) {
	items, err := listAll[domain.LinkItem](ctx, s.famCol(familyID, "links"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.LinkItem, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveLink(ctx context.Context, familyID string, l *domain.LinkItem, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "links").Doc(l.ID).Set(ctx, l)
	if err == nil {
		s.publish(familyID, "links", action, actor, l.Title)
	}
	return err
}

func (s *FirestoreStore) ListVehicles(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Vehicle, error) {
	items, err := listAll[domain.Vehicle](ctx, s.famCol(familyID, "vehicles"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Vehicle, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) GetVehicle(ctx context.Context, familyID, id string) (*domain.Vehicle, error) {
	snap, err := s.famCol(familyID, "vehicles").Doc(id).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var v domain.Vehicle
	if err := snap.DataTo(&v); err != nil {
		return nil, err
	}
	return &v, nil
}
func (s *FirestoreStore) SaveVehicle(ctx context.Context, familyID string, v *domain.Vehicle, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "vehicles").Doc(v.ID).Set(ctx, v)
	if err == nil {
		s.publish(familyID, "vehicles", action, actor, v.Name)
	}
	return err
}

func (s *FirestoreStore) ListServiceLogs(ctx context.Context, familyID string, includeDeleted bool) ([]domain.ServiceLog, error) {
	items, err := listAll[domain.ServiceLog](ctx, s.famCol(familyID, "serviceLogs"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.ServiceLog, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveServiceLog(ctx context.Context, familyID string, sl *domain.ServiceLog, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "serviceLogs").Doc(sl.ID).Set(ctx, sl)
	if err == nil {
		s.publish(familyID, "serviceLogs", action, actor, sl.VehicleName)
	}
	return err
}

func (s *FirestoreStore) ListHomeAssets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.HomeAsset, error) {
	items, err := listAll[domain.HomeAsset](ctx, s.famCol(familyID, "homeAssets"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.HomeAsset, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveHomeAsset(ctx context.Context, familyID string, h *domain.HomeAsset, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "homeAssets").Doc(h.ID).Set(ctx, h)
	if err == nil {
		s.publish(familyID, "homeAssets", action, actor, h.Name)
	}
	return err
}

func (s *FirestoreStore) ListJournals(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Journal, error) {
	items, err := listAll[domain.Journal](ctx, s.famCol(familyID, "journals"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Journal, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveJournal(ctx context.Context, familyID string, j *domain.Journal, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "journals").Doc(j.ID).Set(ctx, j)
	if err == nil {
		s.publish(familyID, "journals", action, actor, j.Title)
	}
	return err
}

func (s *FirestoreStore) ListTimeline(ctx context.Context, familyID string, includeDeleted bool) ([]domain.TimelineItem, error) {
	items, err := listAll[domain.TimelineItem](ctx, s.famCol(familyID, "timeline"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.TimelineItem, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) SaveTimeline(ctx context.Context, familyID string, t *domain.TimelineItem, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "timeline").Doc(t.ID).Set(ctx, t)
	if err == nil {
		s.publish(familyID, "timeline", action, actor, t.Title)
	}
	return err
}

func (s *FirestoreStore) ListApprovals(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Approval, error) {
	items, err := listAll[domain.Approval](ctx, s.famCol(familyID, "approvals"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Approval, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) GetApproval(ctx context.Context, familyID, id string) (*domain.Approval, error) {
	snap, err := s.famCol(familyID, "approvals").Doc(id).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var a domain.Approval
	if err := snap.DataTo(&a); err != nil {
		return nil, err
	}
	return &a, nil
}
func (s *FirestoreStore) SaveApproval(ctx context.Context, familyID string, a *domain.Approval, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "approvals").Doc(a.ID).Set(ctx, a)
	if err == nil {
		s.publish(familyID, "approvals", action, actor, a.Title)
	}
	return err
}

func (s *FirestoreStore) ListSplits(ctx context.Context, familyID string, includeDeleted bool) ([]domain.SplitExpense, error) {
	items, err := listAll[domain.SplitExpense](ctx, s.famCol(familyID, "splits"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.SplitExpense, 0)
	for _, x := range items {
		if includeDeleted || x.DeletedAt == nil {
			out = append(out, x)
		}
	}
	return out, nil
}
func (s *FirestoreStore) GetSplit(ctx context.Context, familyID, id string) (*domain.SplitExpense, error) {
	snap, err := s.famCol(familyID, "splits").Doc(id).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var sp domain.SplitExpense
	if err := snap.DataTo(&sp); err != nil {
		return nil, err
	}
	return &sp, nil
}
func (s *FirestoreStore) SaveSplit(ctx context.Context, familyID string, sp *domain.SplitExpense, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "splits").Doc(sp.ID).Set(ctx, sp)
	if err == nil {
		s.publish(familyID, "splits", action, actor, sp.Title)
	}
	return err
}

// --- Private (strictly under users/{uid}/private) ---

func (s *FirestoreStore) ListPrivateItems(ctx context.Context, uid string) ([]domain.PrivateItem, error) {
	items, err := listAll[domain.PrivateItem](ctx, s.client.Collection("users").Doc(uid).Collection("private"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.PrivateItem, 0)
	for _, it := range items {
		if it.DeletedAt == nil {
			out = append(out, it)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out, nil
}

func (s *FirestoreStore) SavePrivateItem(ctx context.Context, uid string, item *domain.PrivateItem) error {
	cp := *item
	cp.UID = uid
	cp.Content = ""
	_, err := s.client.Collection("users").Doc(uid).Collection("private").Doc(cp.ID).Set(ctx, &cp)
	return err
}

func (s *FirestoreStore) DeletePrivateItem(ctx context.Context, uid, id string) error {
	now := time.Now()
	_, err := s.client.Collection("users").Doc(uid).Collection("private").Doc(id).Update(ctx, []firestore.Update{{Path: "deletedAt", Value: &now}})
	return mapNotFound(err)
}

// --- Trash ---

func (s *FirestoreStore) ListTrash(ctx context.Context, familyID string) ([]domain.TrashEntry, error) {
	out := make([]domain.TrashEntry, 0)
	if txs, err := s.ListTransactions(ctx, familyID, true); err == nil {
		for _, x := range txs {
			if x.DeletedAt != nil {
				out = append(out, domain.TrashEntry{Collection: "transactions", ID: x.ID, Label: x.Category + " — " + x.Note, Amount: x.AmountIDR, DeletedAt: *x.DeletedAt})
			}
		}
	}
	if bills, err := s.ListBills(ctx, familyID, true); err == nil {
		for _, x := range bills {
			if x.DeletedAt != nil {
				out = append(out, domain.TrashEntry{Collection: "bills", ID: x.ID, Label: x.Name, Amount: x.Amount, DeletedAt: *x.DeletedAt})
			}
		}
	}
	if goals, err := s.ListGoals(ctx, familyID, true); err == nil {
		for _, x := range goals {
			if x.DeletedAt != nil {
				out = append(out, domain.TrashEntry{Collection: "goals", ID: x.ID, Label: x.Name, Amount: x.TargetAmount, DeletedAt: *x.DeletedAt})
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].DeletedAt.After(out[j].DeletedAt) })
	return out, nil
}

func (s *FirestoreStore) RestoreItem(ctx context.Context, familyID, collection, id string, actor *domain.Member) error {
	if collection == "transactions" {
		return s.RestoreTransactionAtomic(ctx, familyID, id, actor)
	}
	_, err := s.famCol(familyID, collection).Doc(id).Update(ctx, []firestore.Update{{Path: "deletedAt", Value: nil}})
	if err == nil {
		s.publish(familyID, collection, "restore", actor, "Data dipulihkan")
	}
	return mapNotFound(err)
}

// --- Si Kecil (Tahap 1: Children & Pregnancy Visits) ---

func (s *FirestoreStore) ListChildren(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Child, error) {
	items, err := listAll[domain.Child](ctx, s.famCol(familyID, "children"))
	if err != nil {
		return nil, err
	}
	out := make([]domain.Child, 0, len(items))
	for _, ch := range items {
		if includeDeleted || ch.DeletedAt == nil {
			out = append(out, ch)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.Before(out[j].CreatedAt) })
	return out, nil
}

func (s *FirestoreStore) GetChild(ctx context.Context, familyID, childID string) (*domain.Child, error) {
	snap, err := s.famCol(familyID, "children").Doc(childID).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var ch domain.Child
	if err := snap.DataTo(&ch); err != nil {
		return nil, err
	}
	if ch.DeletedAt != nil {
		return nil, ErrNotFound
	}
	return &ch, nil
}

func (s *FirestoreStore) SaveChild(ctx context.Context, familyID string, ch *domain.Child, actor *domain.Member, action string) error {
	_, err := s.famCol(familyID, "children").Doc(ch.ID).Set(ctx, ch)
	if err == nil {
		s.publish(familyID, "children", action, actor, fmt.Sprintf("Profil Si Kecil %s diperbarui", ch.Name))
	}
	return err
}

func (s *FirestoreStore) ListPregnancyVisits(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.PregnancyVisit, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("pregnancyVisits")
	items, err := listAll[domain.PregnancyVisit](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.PregnancyVisit, 0, len(items))
	for _, v := range items {
		if includeDeleted || v.DeletedAt == nil {
			out = append(out, v)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].VisitDate == out[j].VisitDate {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].VisitDate > out[j].VisitDate
	})
	return out, nil
}

func (s *FirestoreStore) SavePregnancyVisit(ctx context.Context, familyID, childID string, v *domain.PregnancyVisit, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("pregnancyVisits")
	_, err := col.Doc(v.ID).Set(ctx, v)
	if err == nil {
		s.publish(familyID, "pregnancyVisits", action, actor, fmt.Sprintf("Jadwal kontrol kehamilan %s", v.VisitDate))
	}
	return err
}

// --- Si Kecil (Tahap 2: Activities & ASIP Stock FIFO) ---

func (s *FirestoreStore) ListChildActivities(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildActivity, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("activities")
	items, err := listAll[domain.ChildActivity](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.ChildActivity, 0, len(items))
	for _, a := range items {
		if includeDeleted || a.DeletedAt == nil {
			out = append(out, a)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].StartedAt == out[j].StartedAt {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].StartedAt > out[j].StartedAt
	})
	return out, nil
}

func (s *FirestoreStore) FindChildActivityByClientEventID(ctx context.Context, familyID, childID, clientEventID string) (*domain.ChildActivity, error) {
	if clientEventID == "" {
		return nil, ErrNotFound
	}
	col := s.famCol(familyID, "children").Doc(childID).Collection("activities")
	iter := col.Where("clientEventId", "==", clientEventID).Limit(1).Documents(ctx)
	defer iter.Stop()
	doc, err := iter.Next()
	if err == iterator.Done {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var a domain.ChildActivity
	if err := doc.DataTo(&a); err != nil {
		return nil, err
	}
	return &a, nil
}

func (s *FirestoreStore) SaveChildActivity(ctx context.Context, familyID, childID string, act *domain.ChildActivity, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("activities")
	_, err := col.Doc(act.ID).Set(ctx, act)
	if err == nil {
		s.publish(familyID, "activities", action, actor, fmt.Sprintf("Aktivitas Si Kecil: %s", act.Kind))
	}
	return err
}

func (s *FirestoreStore) ListMilkStock(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.MilkStockBatch, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("milkStock")
	items, err := listAll[domain.MilkStockBatch](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.MilkStockBatch, 0, len(items))
	for _, b := range items {
		if includeDeleted || b.DeletedAt == nil {
			out = append(out, b)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		iAvail := out[i].Status == "available" && out[i].RemainingMl > 0
		jAvail := out[j].Status == "available" && out[j].RemainingMl > 0
		if iAvail != jAvail {
			return iAvail
		}
		if iAvail {
			return out[i].PumpedAt < out[j].PumpedAt
		}
		return out[i].PumpedAt > out[j].PumpedAt
	})
	return out, nil
}

func (s *FirestoreStore) SaveMilkStock(ctx context.Context, familyID, childID string, batch *domain.MilkStockBatch, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("milkStock")
	_, err := col.Doc(batch.ID).Set(ctx, batch)
	if err == nil {
		s.publish(familyID, "milkStock", action, actor, fmt.Sprintf("Stok ASIP diperbarui (%d ml)", batch.RemainingMl))
	}
	return err
}

// --- Si Kecil (Tahap 3: Growth & Immunizations) ---

func (s *FirestoreStore) ListGrowthRecords(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.GrowthRecord, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("growth")
	items, err := listAll[domain.GrowthRecord](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.GrowthRecord, 0, len(items))
	for _, r := range items {
		if includeDeleted || r.DeletedAt == nil {
			out = append(out, r)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].MeasuredAt == out[j].MeasuredAt {
			return out[i].CreatedAt.Before(out[j].CreatedAt)
		}
		return out[i].MeasuredAt < out[j].MeasuredAt
	})
	return out, nil
}

func (s *FirestoreStore) SaveGrowthRecord(ctx context.Context, familyID, childID string, rec *domain.GrowthRecord, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("growth")
	_, err := col.Doc(rec.ID).Set(ctx, rec)
	if err == nil {
		s.publish(familyID, "growth", action, actor, fmt.Sprintf("Pengukuran tumbuh kembang (%s)", rec.MeasuredAt))
	}
	return err
}

func (s *FirestoreStore) ListImmunizations(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ImmunizationRecord, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("immunizations")
	items, err := listAll[domain.ImmunizationRecord](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.ImmunizationRecord, 0, len(items))
	for _, im := range items {
		if includeDeleted || im.DeletedAt == nil {
			out = append(out, im)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].RecommendedAgeMonths != out[j].RecommendedAgeMonths {
			return out[i].RecommendedAgeMonths < out[j].RecommendedAgeMonths
		}
		if out[i].DueDate != out[j].DueDate {
			return out[i].DueDate < out[j].DueDate
		}
		return out[i].VaccineName < out[j].VaccineName
	})
	return out, nil
}

func (s *FirestoreStore) SaveImmunization(ctx context.Context, familyID, childID string, imm *domain.ImmunizationRecord, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("immunizations")
	_, err := col.Doc(imm.ID).Set(ctx, imm)
	if err == nil {
		s.publish(familyID, "immunizations", action, actor, fmt.Sprintf("Imunisasi: %s", imm.VaccineName))
	}
	return err
}

// --- Si Kecil (Tahap 4: Meals, Milestones, Health Records & Documents) ---

func (s *FirestoreStore) ListChildMeals(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildMeal, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("meals")
	items, err := listAll[domain.ChildMeal](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.ChildMeal, 0, len(items))
	for _, m := range items {
		if includeDeleted || m.DeletedAt == nil {
			out = append(out, m)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Date == out[j].Date {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].Date > out[j].Date
	})
	return out, nil
}

func (s *FirestoreStore) SaveChildMeal(ctx context.Context, familyID, childID string, m *domain.ChildMeal, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("meals")
	_, err := col.Doc(m.ID).Set(ctx, m)
	if err == nil {
		s.publish(familyID, "meals", action, actor, fmt.Sprintf("MPASI: %s", m.Title))
	}
	return err
}

func (s *FirestoreStore) ListChildMilestones(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildMilestone, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("milestones")
	items, err := listAll[domain.ChildMilestone](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.ChildMilestone, 0, len(items))
	for _, ms := range items {
		if includeDeleted || ms.DeletedAt == nil {
			out = append(out, ms)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Date == out[j].Date {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].Date > out[j].Date
	})
	return out, nil
}

func (s *FirestoreStore) SaveChildMilestone(ctx context.Context, familyID, childID string, ms *domain.ChildMilestone, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("milestones")
	_, err := col.Doc(ms.ID).Set(ctx, ms)
	if err == nil {
		s.publish(familyID, "milestones", action, actor, fmt.Sprintf("Momen Si Kecil: %s", ms.Title))
	}
	return err
}

func (s *FirestoreStore) ListChildHealthRecords(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildHealthRecord, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("healthRecords")
	items, err := listAll[domain.ChildHealthRecord](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.ChildHealthRecord, 0, len(items))
	for _, hr := range items {
		if includeDeleted || hr.DeletedAt == nil {
			out = append(out, hr)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Date == out[j].Date {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].Date > out[j].Date
	})
	return out, nil
}

func (s *FirestoreStore) SaveChildHealthRecord(ctx context.Context, familyID, childID string, hr *domain.ChildHealthRecord, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("healthRecords")
	_, err := col.Doc(hr.ID).Set(ctx, hr)
	if err == nil {
		s.publish(familyID, "healthRecords", action, actor, fmt.Sprintf("Kesehatan Si Kecil: %s", hr.Title))
	}
	return err
}

func (s *FirestoreStore) ListChildDocuments(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildDocument, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("documents")
	items, err := listAll[domain.ChildDocument](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.ChildDocument, 0, len(items))
	for _, d := range items {
		if includeDeleted || d.DeletedAt == nil {
			out = append(out, d)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].DocType != out[j].DocType {
			return out[i].DocType < out[j].DocType
		}
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	return out, nil
}

func (s *FirestoreStore) SaveChildDocument(ctx context.Context, familyID, childID string, doc *domain.ChildDocument, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("documents")
	_, err := col.Doc(doc.ID).Set(ctx, doc)
	if err == nil {
		s.publish(familyID, "documents", action, actor, fmt.Sprintf("Dokumen Si Kecil: %s", doc.Title))
	}
	return err
}

// --- Si Kecil (Tahap 3: Reminders & Private User Notifications/Devices) ---

func (s *FirestoreStore) ListChildReminders(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildReminder, error) {
	col := s.famCol(familyID, "children").Doc(childID).Collection("reminders")
	items, err := listAll[domain.ChildReminder](ctx, col)
	if err != nil {
		return nil, err
	}
	out := make([]domain.ChildReminder, 0, len(items))
	for _, r := range items {
		if includeDeleted || r.DeletedAt == nil {
			out = append(out, r)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Enabled != out[j].Enabled {
			return out[i].Enabled
		}
		if out[i].NextTriggerAt != out[j].NextTriggerAt {
			if out[i].NextTriggerAt == "" {
				return false
			}
			if out[j].NextTriggerAt == "" {
				return true
			}
			return out[i].NextTriggerAt < out[j].NextTriggerAt
		}
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	return out, nil
}

func (s *FirestoreStore) GetChildReminder(ctx context.Context, familyID, childID, reminderID string) (*domain.ChildReminder, error) {
	snap, err := s.famCol(familyID, "children").Doc(childID).Collection("reminders").Doc(reminderID).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var rem domain.ChildReminder
	if err := snap.DataTo(&rem); err != nil {
		return nil, err
	}
	if rem.DeletedAt != nil {
		return nil, ErrNotFound
	}
	return &rem, nil
}

func (s *FirestoreStore) SaveChildReminder(ctx context.Context, familyID, childID string, rem *domain.ChildReminder, actor *domain.Member, action string) error {
	col := s.famCol(familyID, "children").Doc(childID).Collection("reminders")
	_, err := col.Doc(rem.ID).Set(ctx, rem)
	if err == nil {
		s.publish(familyID, "reminders", action, actor, fmt.Sprintf("Pengingat Si Kecil: %s", rem.Title))
	}
	return err
}

func (s *FirestoreStore) GetNotificationPrefs(ctx context.Context, uid string) (*domain.NotificationPreferences, error) {
	snap, err := s.client.Collection("users").Doc(uid).Collection("private").Doc("notificationPrefs").Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var prefs domain.NotificationPreferences
	if err := snap.DataTo(&prefs); err != nil {
		return nil, err
	}
	return &prefs, nil
}

func (s *FirestoreStore) SaveNotificationPrefs(ctx context.Context, uid string, prefs *domain.NotificationPreferences) error {
	_, err := s.client.Collection("users").Doc(uid).Collection("private").Doc("notificationPrefs").Set(ctx, prefs)
	return err
}

func (s *FirestoreStore) ListDeviceTokens(ctx context.Context, uid string) ([]domain.DeviceToken, error) {
	col := s.client.Collection("users").Doc(uid).Collection("private").Doc("fcm").Collection("tokens")
	items, err := listAll[domain.DeviceToken](ctx, col)
	if err != nil {
		return nil, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].UpdatedAt.After(items[j].UpdatedAt) })
	return items, nil
}

func (s *FirestoreStore) SaveDeviceToken(ctx context.Context, uid string, dt *domain.DeviceToken) error {
	col := s.client.Collection("users").Doc(uid).Collection("private").Doc("fcm").Collection("tokens")
	_, err := col.Doc(dt.DeviceID).Set(ctx, dt)
	return err
}

func (s *FirestoreStore) DeleteDeviceToken(ctx context.Context, uid, deviceID string) error {
	col := s.client.Collection("users").Doc(uid).Collection("private").Doc("fcm").Collection("tokens")
	_, err := col.Doc(deviceID).Delete(ctx)
	if status.Code(err) == codes.NotFound {
		return nil
	}
	return err
}

func (s *FirestoreStore) ListNotifications(ctx context.Context, uid string, limit int) ([]domain.InAppNotification, error) {
	col := s.client.Collection("users").Doc(uid).Collection("private").Doc("inbox").Collection("items")
	q := col.OrderBy("updatedAt", firestore.Desc)
	if limit > 0 {
		q = q.Limit(limit)
	}
	iter := q.Documents(ctx)
	defer iter.Stop()
	items := make([]domain.InAppNotification, 0)
	for {
		doc, err := iter.Next()
		if err == iterator.Done {
			break
		}
		if err != nil {
			return nil, err
		}
		var n domain.InAppNotification
		if err := doc.DataTo(&n); err != nil {
			return nil, err
		}
		items = append(items, n)
	}
	return items, nil
}

func (s *FirestoreStore) GetNotification(ctx context.Context, uid, notifID string) (*domain.InAppNotification, error) {
	snap, err := s.client.Collection("users").Doc(uid).Collection("private").Doc("inbox").Collection("items").Doc(notifID).Get(ctx)
	if err != nil {
		return nil, mapNotFound(err)
	}
	var n domain.InAppNotification
	if err := snap.DataTo(&n); err != nil {
		return nil, err
	}
	return &n, nil
}

func (s *FirestoreStore) SaveNotification(ctx context.Context, uid string, n *domain.InAppNotification) error {
	cp := *n
	cp.UID = uid
	_, err := s.client.Collection("users").Doc(uid).Collection("private").Doc("inbox").Collection("items").Doc(cp.ID).Set(ctx, &cp)
	if err == nil && cp.FamilyID != "" {
		s.publish(cp.FamilyID, "notifications", "update", nil, "")
	}
	return err
}
