package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"ayfa-api/internal/domain"
)

type familyData struct {
	Family        domain.Family                 `json:"family"`
	Members       map[string]domain.Member      `json:"members"`
	Invites       map[string]domain.Invite      `json:"invites"`
	Wallets       map[string]domain.Wallet      `json:"wallets"`
	Transactions  map[string]domain.Transaction `json:"transactions"`
	Budgets       map[string]domain.Budget      `json:"budgets"`
	Bills         map[string]domain.Bill        `json:"bills"`
	Debts         map[string]domain.Debt        `json:"debts"`
	Goals         map[string]domain.Goal        `json:"goals"`
	Assets        map[string]domain.Asset       `json:"assets"`
	Events        map[string]domain.Event       `json:"events"`
	Tasks         map[string]domain.Task        `json:"tasks"`
	ShoppingItems map[string]domain.ShoppingItem `json:"shoppingItems"`
	Links         map[string]domain.LinkItem    `json:"links"`
	Vehicles      map[string]domain.Vehicle     `json:"vehicles"`
	ServiceLogs   map[string]domain.ServiceLog  `json:"serviceLogs"`
	HomeAssets    map[string]domain.HomeAsset   `json:"homeAssets"`
	Journals      map[string]domain.Journal     `json:"journals"`
	Timeline      map[string]domain.TimelineItem `json:"timeline"`
	Approvals       map[string]domain.Approval                  `json:"approvals"`
	Splits          map[string]domain.SplitExpense              `json:"splits"`
	Children        map[string]domain.Child                     `json:"children,omitempty"`
	PregnancyVisits map[string]map[string]domain.PregnancyVisit `json:"pregnancyVisits,omitempty"`
	ChildActivities map[string]map[string]domain.ChildActivity      `json:"childActivities,omitempty"`
	MilkStock       map[string]map[string]domain.MilkStockBatch     `json:"milkStock,omitempty"`
	GrowthRecords      map[string]map[string]domain.GrowthRecord       `json:"growthRecords,omitempty"`
	Immunizations      map[string]map[string]domain.ImmunizationRecord `json:"immunizations,omitempty"`
	ChildMeals         map[string]map[string]domain.ChildMeal          `json:"childMeals,omitempty"`
	ChildMilestones    map[string]map[string]domain.ChildMilestone     `json:"childMilestones,omitempty"`
	ChildHealthRecords map[string]map[string]domain.ChildHealthRecord  `json:"childHealthRecords,omitempty"`
	ChildDocuments     map[string]map[string]domain.ChildDocument      `json:"childDocuments,omitempty"`
	ChildReminders     map[string]map[string]domain.ChildReminder      `json:"childReminders,omitempty"`
}

func newFamilyData(fam domain.Family) *familyData {
	return &familyData{
		Family:          fam,
		Members:         make(map[string]domain.Member),
		Invites:         make(map[string]domain.Invite),
		Wallets:         make(map[string]domain.Wallet),
		Transactions:    make(map[string]domain.Transaction),
		Budgets:         make(map[string]domain.Budget),
		Bills:           make(map[string]domain.Bill),
		Debts:           make(map[string]domain.Debt),
		Goals:           make(map[string]domain.Goal),
		Assets:          make(map[string]domain.Asset),
		Events:          make(map[string]domain.Event),
		Tasks:           make(map[string]domain.Task),
		ShoppingItems:   make(map[string]domain.ShoppingItem),
		Links:           make(map[string]domain.LinkItem),
		Vehicles:        make(map[string]domain.Vehicle),
		ServiceLogs:     make(map[string]domain.ServiceLog),
		HomeAssets:      make(map[string]domain.HomeAsset),
		Journals:        make(map[string]domain.Journal),
		Timeline:        make(map[string]domain.TimelineItem),
		Approvals:       make(map[string]domain.Approval),
		Splits:          make(map[string]domain.SplitExpense),
		Children:        make(map[string]domain.Child),
		PregnancyVisits: make(map[string]map[string]domain.PregnancyVisit),
		ChildActivities: make(map[string]map[string]domain.ChildActivity),
		MilkStock:       make(map[string]map[string]domain.MilkStockBatch),
		GrowthRecords:      make(map[string]map[string]domain.GrowthRecord),
		Immunizations:      make(map[string]map[string]domain.ImmunizationRecord),
		ChildMeals:         make(map[string]map[string]domain.ChildMeal),
		ChildMilestones:    make(map[string]map[string]domain.ChildMilestone),
		ChildHealthRecords: make(map[string]map[string]domain.ChildHealthRecord),
		ChildDocuments:     make(map[string]map[string]domain.ChildDocument),
		ChildReminders:     make(map[string]map[string]domain.ChildReminder),
	}
}

type memorySnapshot struct {
	Users             map[string]domain.User                        `json:"users"`
	PasswordHashes    map[string]string                             `json:"passwordHashes,omitempty"`
	Families          map[string]*familyData                        `json:"families"`
	Private           map[string]map[string]domain.PrivateItem      `json:"private"`
	NotificationPrefs map[string]domain.NotificationPreferences     `json:"notificationPrefs,omitempty"`
	DeviceTokens      map[string]map[string]domain.DeviceToken      `json:"deviceTokens,omitempty"`
	Notifications     map[string]map[string]domain.InAppNotification `json:"notifications,omitempty"`
}

type MemoryStore struct {
	mu                sync.RWMutex
	dataFile          string
	users             map[string]domain.User
	families          map[string]*familyData
	private           map[string]map[string]domain.PrivateItem
	notificationPrefs map[string]domain.NotificationPreferences
	deviceTokens      map[string]map[string]domain.DeviceToken
	notifications     map[string]map[string]domain.InAppNotification
	sysConfig         map[string][]byte
	backupRuns        []BackupRunRecord

	subMu sync.RWMutex
	subs  map[string]map[chan domain.SyncEvent]struct{}
}

func NewMemoryStore(dataFile string, seed bool) *MemoryStore {
	s := &MemoryStore{
		dataFile:          dataFile,
		users:             make(map[string]domain.User),
		families:          make(map[string]*familyData),
		private:           make(map[string]map[string]domain.PrivateItem),
		notificationPrefs: make(map[string]domain.NotificationPreferences),
		deviceTokens:      make(map[string]map[string]domain.DeviceToken),
		notifications:     make(map[string]map[string]domain.InAppNotification),
		subs:              make(map[string]map[chan domain.SyncEvent]struct{}),
	}
	if dataFile != "" {
		if err := s.loadFromFile(); err == nil && len(s.users) > 0 {
			return s
		}
	}
	if seed {
		s.seedDemoData()
		if dataFile != "" {
			s.persistLocked()
		}
	}
	return s
}

func (s *MemoryStore) loadFromFile() error {
	raw, err := os.ReadFile(s.dataFile)
	if err != nil {
		return err
	}
	var snap memorySnapshot
	if err := json.Unmarshal(raw, &snap); err != nil {
		return err
	}
	if snap.Users != nil {
		s.users = snap.Users
		for uid, u := range s.users {
			if snap.PasswordHashes != nil {
				if ph, ok := snap.PasswordHashes[uid]; ok {
					u.PasswordHash = ph
				}
			}
			u.HasPassword = u.PasswordHash != ""
			u.HasPIN = u.PINHash != ""
			s.users[uid] = u
		}
	}
	if snap.Families != nil {
		s.families = snap.Families
		for _, fd := range s.families {
			if fd.Children == nil {
				fd.Children = make(map[string]domain.Child)
			}
			if fd.PregnancyVisits == nil {
				fd.PregnancyVisits = make(map[string]map[string]domain.PregnancyVisit)
			}
			if fd.ChildActivities == nil {
				fd.ChildActivities = make(map[string]map[string]domain.ChildActivity)
			}
			if fd.MilkStock == nil {
				fd.MilkStock = make(map[string]map[string]domain.MilkStockBatch)
			}
			if fd.GrowthRecords == nil {
				fd.GrowthRecords = make(map[string]map[string]domain.GrowthRecord)
			}
			if fd.Immunizations == nil {
				fd.Immunizations = make(map[string]map[string]domain.ImmunizationRecord)
			}
			if fd.ChildMeals == nil {
				fd.ChildMeals = make(map[string]map[string]domain.ChildMeal)
			}
			if fd.ChildMilestones == nil {
				fd.ChildMilestones = make(map[string]map[string]domain.ChildMilestone)
			}
			if fd.ChildHealthRecords == nil {
				fd.ChildHealthRecords = make(map[string]map[string]domain.ChildHealthRecord)
			}
			if fd.ChildDocuments == nil {
				fd.ChildDocuments = make(map[string]map[string]domain.ChildDocument)
			}
			if fd.ChildReminders == nil {
				fd.ChildReminders = make(map[string]map[string]domain.ChildReminder)
			}
		}
	}
	if snap.Private != nil {
		s.private = snap.Private
	}
	if snap.NotificationPrefs != nil {
		s.notificationPrefs = snap.NotificationPrefs
	}
	if snap.DeviceTokens != nil {
		s.deviceTokens = snap.DeviceTokens
	}
	if snap.Notifications != nil {
		s.notifications = snap.Notifications
	}
	return nil
}

func (s *MemoryStore) persistLocked() {
	if s.dataFile == "" {
		return
	}
	pwHashes := make(map[string]string)
	for uid, u := range s.users {
		if u.PasswordHash != "" {
			pwHashes[uid] = u.PasswordHash
		}
	}
	snap := memorySnapshot{
		Users:             s.users,
		PasswordHashes:    pwHashes,
		Families:          s.families,
		Private:           s.private,
		NotificationPrefs: s.notificationPrefs,
		DeviceTokens:      s.deviceTokens,
		Notifications:     s.notifications,
	}
	raw, err := json.MarshalIndent(snap, "", "  ")
	if err != nil {
		return
	}
	_ = os.MkdirAll(filepath.Dir(s.dataFile), 0o755)
	_ = os.WriteFile(s.dataFile, raw, 0o600)
}

func (s *MemoryStore) publish(familyID, collection, action string, actor *domain.Member, summary string) {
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

func (s *MemoryStore) Subscribe(familyID string) (<-chan domain.SyncEvent, func()) {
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

func (s *MemoryStore) getFamLocked(familyID string) (*familyData, error) {
	f, ok := s.families[familyID]
	if !ok {
		return nil, ErrNotFound
	}
	return f, nil
}

// --- Users ---

func (s *MemoryStore) GetUser(_ context.Context, uid string) (*domain.User, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	u, ok := s.users[uid]
	if !ok {
		return nil, ErrNotFound
	}
	u.HasPIN = u.PINHash != ""
	u.HasPassword = u.PasswordHash != ""
	return &u, nil
}

func (s *MemoryStore) GetUserByEmail(_ context.Context, email string) (*domain.User, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	target := strings.ToLower(strings.TrimSpace(email))
	for _, u := range s.users {
		if strings.ToLower(u.Email) == target {
			cp := u
			cp.HasPIN = cp.PINHash != ""
			cp.HasPassword = cp.PasswordHash != ""
			return &cp, nil
		}
	}
	return nil, ErrNotFound
}

func (s *MemoryStore) SaveUser(_ context.Context, user *domain.User) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := *user
	cp.HasPIN = cp.PINHash != ""
	cp.HasPassword = cp.PasswordHash != ""
	s.users[cp.UID] = cp
	s.persistLocked()
	return nil
}

func (s *MemoryStore) ListDevUsers(_ context.Context) ([]domain.User, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]domain.User, 0, len(s.users))
	for _, u := range s.users {
		cp := u
		cp.HasPIN = cp.PINHash != ""
		cp.PINHash = ""
		cp.HasPassword = cp.PasswordHash != ""
		cp.PasswordHash = ""
		out = append(out, cp)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].DisplayName < out[j].DisplayName })
	return out, nil
}

// --- Families, Members & Invites ---

func (s *MemoryStore) CreateFamily(_ context.Context, fam *domain.Family, founder *domain.Member) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	fd := newFamilyData(*fam)
	fd.Members[founder.UID] = *founder
	s.families[fam.ID] = fd
	if u, ok := s.users[founder.UID]; ok {
		u.FamilyID = fam.ID
		s.users[founder.UID] = u
	}
	s.persistLocked()
	return nil
}

func (s *MemoryStore) GetFamily(_ context.Context, familyID string) (*domain.Family, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	cp := fd.Family
	return &cp, nil
}

func (s *MemoryStore) ListAllFamilyIDs(_ context.Context) ([]string, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ids := make([]string, 0, len(s.families))
	for id := range s.families {
		ids = append(ids, id)
	}
	return ids, nil
}

func (s *MemoryStore) UpdateFamily(_ context.Context, fam *domain.Family) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(fam.ID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Family = *fam
	s.persistLocked()
	s.mu.Unlock()
	s.publish(fam.ID, "settings", "update", nil, "Pengaturan keluarga diperbarui")
	return nil
}

func (s *MemoryStore) IsFamilyMember(_ context.Context, familyID, uid string) (bool, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, ok := s.families[familyID]
	if !ok {
		return false, nil
	}
	_, isMember := fd.Members[uid]
	return isMember, nil
}

func (s *MemoryStore) ListMembers(_ context.Context, familyID string) ([]domain.Member, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Member, 0, len(fd.Members))
	for _, m := range fd.Members {
		out = append(out, m)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].JoinedAt.Before(out[j].JoinedAt) })
	return out, nil
}

func (s *MemoryStore) AddMember(_ context.Context, familyID string, m *domain.Member) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Members[m.UID] = *m
	if u, ok := s.users[m.UID]; ok {
		u.FamilyID = familyID
		s.users[m.UID] = u
	}
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "members", "create", m, fmt.Sprintf("%s bergabung ke ruang keluarga", m.DisplayName))
	return nil
}

func (s *MemoryStore) UpdateMemberProfile(_ context.Context, familyID, uid, displayName, role, avatarURL string) error {
	s.mu.Lock()
	fd, ok := s.families[familyID]
	if !ok {
		s.mu.Unlock()
		return nil
	}
	m, exists := fd.Members[uid]
	if !exists {
		s.mu.Unlock()
		return nil
	}
	m.DisplayName = displayName
	m.Role = role
	m.AvatarURL = avatarURL
	fd.Members[uid] = m
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "members", "update", &m, fmt.Sprintf("Profil %s diperbarui", m.DisplayName))
	return nil
}

func (s *MemoryStore) CreateInvite(_ context.Context, familyID string, inv *domain.Invite) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return err
	}
	fd.Invites[inv.ID] = *inv
	s.persistLocked()
	return nil
}

func (s *MemoryStore) ListInvites(_ context.Context, familyID string) ([]domain.Invite, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Invite, 0, len(fd.Invites))
	for _, inv := range fd.Invites {
		out = append(out, inv)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out, nil
}

func (s *MemoryStore) FindInviteByCode(_ context.Context, code string) (*domain.Invite, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	upper := strings.ToUpper(strings.TrimSpace(code))
	for _, fd := range s.families {
		for _, inv := range fd.Invites {
			if strings.ToUpper(inv.Code) == upper {
				cp := inv
				return &cp, nil
			}
		}
	}
	return nil, ErrNotFound
}

func (s *MemoryStore) UpdateInvite(_ context.Context, familyID string, inv *domain.Invite) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return err
	}
	fd.Invites[inv.ID] = *inv
	s.persistLocked()
	return nil
}

// --- Wallets ---

func (s *MemoryStore) ListWallets(_ context.Context, familyID string, includeDeleted bool) ([]domain.Wallet, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Wallet, 0, len(fd.Wallets))
	for _, w := range fd.Wallets {
		if !includeDeleted && w.DeletedAt != nil {
			continue
		}
		w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
		out = append(out, w)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (s *MemoryStore) GetWallet(_ context.Context, familyID, id string) (*domain.Wallet, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	w, ok := fd.Wallets[id]
	if !ok {
		return nil, ErrNotFound
	}
	w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
	return &w, nil
}

func (s *MemoryStore) SaveWallet(_ context.Context, familyID string, w *domain.Wallet, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
	fd.Wallets[w.ID] = *w
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "wallets", action, actor, fmt.Sprintf("Wallet %s (%s)", w.Name, action))
	return nil
}

// --- Transactions (Atomic Balance Updates) ---

func (s *MemoryStore) ListTransactions(_ context.Context, familyID string, includeDeleted bool) ([]domain.Transaction, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Transaction, 0, len(fd.Transactions))
	for _, tx := range fd.Transactions {
		if !includeDeleted && tx.DeletedAt != nil {
			continue
		}
		if w, ok := fd.Wallets[tx.WalletID]; ok {
			tx.WalletName = w.Name
		}
		if tx.ToWalletID != "" {
			if tw, ok := fd.Wallets[tx.ToWalletID]; ok {
				tx.ToWalletName = tw.Name
			}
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

func (s *MemoryStore) FindTransactionByClientTxID(_ context.Context, familyID, clientTxID string) (*domain.Transaction, error) {
	if clientTxID == "" {
		return nil, ErrNotFound
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	for _, tx := range fd.Transactions {
		if tx.ClientTxID == clientTxID {
			cp := tx
			return &cp, nil
		}
	}
	return nil, ErrNotFound
}

func applyTxToWallets(fd *familyData, tx *domain.Transaction, reverse bool) error {
	w, ok := fd.Wallets[tx.WalletID]
	if !ok || w.DeletedAt != nil {
		return fmt.Errorf("%w: wallet sumber tidak ditemukan", ErrNotFound)
	}
	sign := int64(1)
	if reverse {
		sign = -1
	}
	now := time.Now()
	switch tx.Type {
	case "income":
		w.Balance += sign * tx.Amount
	case "expense":
		w.Balance -= sign * tx.Amount
	case "transfer":
		tw, ok := fd.Wallets[tx.ToWalletID]
		if !ok || tw.DeletedAt != nil {
			return fmt.Errorf("%w: wallet tujuan tidak ditemukan", ErrNotFound)
		}
		w.Balance -= sign * tx.Amount
		creditAmount := tx.Amount
		if tw.Currency != w.Currency {
			if tw.Currency == "IDR" {
				creditAmount = tx.AmountIDR
			} else if tw.RateToIDR > 0 {
				creditAmount = (tx.AmountIDR * 100) / tw.RateToIDR
			}
		}
		tw.Balance += sign * creditAmount
		tw.BalanceIDR = domain.ComputeBalanceIDR(tw.Balance, tw.Currency, tw.RateToIDR)
		tw.UpdatedAt = now
		fd.Wallets[tw.ID] = tw
	default:
		return fmt.Errorf("tipe transaksi tidak valid: %s", tx.Type)
	}
	w.BalanceIDR = domain.ComputeBalanceIDR(w.Balance, w.Currency, w.RateToIDR)
	w.UpdatedAt = now
	fd.Wallets[w.ID] = w
	return nil
}

func (s *MemoryStore) CreateTransactionAtomic(_ context.Context, familyID string, tx *domain.Transaction, actor *domain.Member) (*domain.Transaction, bool, error) {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return nil, false, err
	}
	if tx.ClientTxID != "" {
		for _, existing := range fd.Transactions {
			if existing.ClientTxID == tx.ClientTxID {
				cp := existing
				s.mu.Unlock()
				return &cp, true, nil
			}
		}
	}
	w, ok := fd.Wallets[tx.WalletID]
	if !ok || w.DeletedAt != nil {
		s.mu.Unlock()
		return nil, false, fmt.Errorf("%w: wallet sumber tidak ditemukan", ErrNotFound)
	}
	tx.Currency = w.Currency
	tx.AmountIDR = domain.ComputeBalanceIDR(tx.Amount, w.Currency, w.RateToIDR)
	tx.WalletName = w.Name
	if tx.ToWalletID != "" {
		if tw, ok := fd.Wallets[tx.ToWalletID]; ok {
			tx.ToWalletName = tw.Name
		}
	}
	if err := applyTxToWallets(fd, tx, false); err != nil {
		s.mu.Unlock()
		return nil, false, err
	}
	fd.Transactions[tx.ID] = *tx
	s.persistLocked()
	s.mu.Unlock()

	label := "pengeluaran"
	if tx.Type == "income" {
		label = "pemasukan"
	} else if tx.Type == "transfer" {
		label = "transfer"
	}
	s.publish(familyID, "transactions", "create", actor, fmt.Sprintf("%s mencatat %s: %s", tx.CreatedByName, label, tx.Category))
	cp := *tx
	return &cp, false, nil
}

func (s *MemoryStore) UpdateTransactionAtomic(_ context.Context, familyID string, updated *domain.Transaction, actor *domain.Member) (*domain.Transaction, error) {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	oldTx, ok := fd.Transactions[updated.ID]
	if !ok || oldTx.DeletedAt != nil {
		s.mu.Unlock()
		return nil, ErrNotFound
	}
	w, ok := fd.Wallets[updated.WalletID]
	if !ok || w.DeletedAt != nil {
		s.mu.Unlock()
		return nil, fmt.Errorf("%w: wallet sumber tidak ditemukan", ErrNotFound)
	}
	if err := applyTxToWallets(fd, &oldTx, true); err != nil {
		s.mu.Unlock()
		return nil, err
	}
	updated.ClientTxID = oldTx.ClientTxID
	updated.CreatedBy = oldTx.CreatedBy
	updated.CreatedByName = oldTx.CreatedByName
	updated.CreatedAt = oldTx.CreatedAt
	if updated.Time == "" {
		updated.Time = oldTx.Time
	}
	if updated.RawText == "" {
		updated.RawText = oldTx.RawText
	}
	if updated.ReceiptRef == "" {
		updated.ReceiptRef = oldTx.ReceiptRef
	}
	updated.Currency = w.Currency
	updated.AmountIDR = domain.ComputeBalanceIDR(updated.Amount, w.Currency, w.RateToIDR)
	updated.WalletName = w.Name
	if updated.Type == "transfer" && updated.ToWalletID != "" {
		if tw, ok := fd.Wallets[updated.ToWalletID]; ok {
			updated.ToWalletName = tw.Name
		}
	} else {
		updated.ToWalletID = ""
		updated.ToWalletName = ""
	}
	if err := applyTxToWallets(fd, updated, false); err != nil {
		_ = applyTxToWallets(fd, &oldTx, false)
		s.mu.Unlock()
		return nil, err
	}
	fd.Transactions[updated.ID] = *updated
	s.persistLocked()
	s.mu.Unlock()

	s.publish(familyID, "transactions", "update", actor, fmt.Sprintf("Transaksi %s diperbarui", updated.Category))
	cp := *updated
	return &cp, nil
}

func (s *MemoryStore) SoftDeleteTransactionAtomic(_ context.Context, familyID, id string, actor *domain.Member) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	tx, ok := fd.Transactions[id]
	if !ok {
		s.mu.Unlock()
		return ErrNotFound
	}
	if tx.DeletedAt != nil {
		s.mu.Unlock()
		return nil
	}
	if err := applyTxToWallets(fd, &tx, true); err != nil {
		s.mu.Unlock()
		return err
	}
	now := time.Now()
	tx.DeletedAt = &now
	fd.Transactions[id] = tx
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "transactions", "delete", actor, fmt.Sprintf("Transaksi %s dipindahkan ke sampah", tx.Category))
	return nil
}

func (s *MemoryStore) RestoreTransactionAtomic(_ context.Context, familyID, id string, actor *domain.Member) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	tx, ok := fd.Transactions[id]
	if !ok {
		s.mu.Unlock()
		return ErrNotFound
	}
	if tx.DeletedAt == nil {
		s.mu.Unlock()
		return nil
	}
	if err := applyTxToWallets(fd, &tx, false); err != nil {
		s.mu.Unlock()
		return err
	}
	tx.DeletedAt = nil
	fd.Transactions[id] = tx
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "transactions", "restore", actor, fmt.Sprintf("Transaksi %s dipulihkan", tx.Category))
	return nil
}

// --- Budgets ---

func (s *MemoryStore) ListBudgets(_ context.Context, familyID string, includeDeleted bool) ([]domain.Budget, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Budget, 0, len(fd.Budgets))
	for _, b := range fd.Budgets {
		if !includeDeleted && b.DeletedAt != nil {
			continue
		}
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Category < out[j].Category })
	return out, nil
}

func (s *MemoryStore) SaveBudget(_ context.Context, familyID string, b *domain.Budget, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Budgets[b.ID] = *b
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "budgets", action, actor, fmt.Sprintf("Anggaran %s diperbarui", b.Category))
	return nil
}

// --- Bills ---

func (s *MemoryStore) ListBills(_ context.Context, familyID string, includeDeleted bool) ([]domain.Bill, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Bill, 0, len(fd.Bills))
	for _, b := range fd.Bills {
		if !includeDeleted && b.DeletedAt != nil {
			continue
		}
		out = append(out, b)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].DueDay < out[j].DueDay })
	return out, nil
}

func (s *MemoryStore) GetBill(_ context.Context, familyID, id string) (*domain.Bill, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	b, ok := fd.Bills[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &b, nil
}

func (s *MemoryStore) SaveBill(_ context.Context, familyID string, b *domain.Bill, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Bills[b.ID] = *b
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "bills", action, actor, fmt.Sprintf("Tagihan %s diperbarui", b.Name))
	return nil
}

// --- Debts ---

func (s *MemoryStore) ListDebts(_ context.Context, familyID string, includeDeleted bool) ([]domain.Debt, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Debt, 0, len(fd.Debts))
	for _, d := range fd.Debts {
		if !includeDeleted && d.DeletedAt != nil {
			continue
		}
		out = append(out, d)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].DueDay < out[j].DueDay })
	return out, nil
}

func (s *MemoryStore) GetDebt(_ context.Context, familyID, id string) (*domain.Debt, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	d, ok := fd.Debts[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &d, nil
}

func (s *MemoryStore) SaveDebt(_ context.Context, familyID string, d *domain.Debt, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Debts[d.ID] = *d
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "debts", action, actor, fmt.Sprintf("Catatan %s diperbarui", d.Name))
	return nil
}

// --- Goals ---

func (s *MemoryStore) ListGoals(_ context.Context, familyID string, includeDeleted bool) ([]domain.Goal, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Goal, 0, len(fd.Goals))
	for _, g := range fd.Goals {
		if !includeDeleted && g.DeletedAt != nil {
			continue
		}
		out = append(out, g)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (s *MemoryStore) GetGoal(_ context.Context, familyID, id string) (*domain.Goal, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	g, ok := fd.Goals[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &g, nil
}

func (s *MemoryStore) SaveGoal(_ context.Context, familyID string, g *domain.Goal, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Goals[g.ID] = *g
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "goals", action, actor, fmt.Sprintf("Goal %s diperbarui", g.Name))
	return nil
}

// --- Assets ---

func (s *MemoryStore) ListAssets(_ context.Context, familyID string, includeDeleted bool) ([]domain.Asset, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Asset, 0, len(fd.Assets))
	for _, a := range fd.Assets {
		if !includeDeleted && a.DeletedAt != nil {
			continue
		}
		out = append(out, a)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ValueAmount > out[j].ValueAmount })
	return out, nil
}

func (s *MemoryStore) SaveAsset(_ context.Context, familyID string, a *domain.Asset, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Assets[a.ID] = *a
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "assets", action, actor, fmt.Sprintf("Aset %s diperbarui", a.Name))
	return nil
}

// --- Calendar ---

func (s *MemoryStore) ListEvents(_ context.Context, familyID string, includeDeleted bool) ([]domain.Event, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Event, 0, len(fd.Events))
	for _, e := range fd.Events {
		if !includeDeleted && e.DeletedAt != nil {
			continue
		}
		out = append(out, e)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].StartAt < out[j].StartAt })
	return out, nil
}

func (s *MemoryStore) SaveEvent(_ context.Context, familyID string, e *domain.Event, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Events[e.ID] = *e
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "events", action, actor, fmt.Sprintf("Agenda %s diperbarui", e.Title))
	return nil
}

func (s *MemoryStore) ListTasks(_ context.Context, familyID string, includeDeleted bool) ([]domain.Task, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Task, 0, len(fd.Tasks))
	for _, t := range fd.Tasks {
		if !includeDeleted && t.DeletedAt != nil {
			continue
		}
		out = append(out, t)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Completed != out[j].Completed {
			return !out[i].Completed
		}
		return out[i].DueDate < out[j].DueDate
	})
	return out, nil
}

func (s *MemoryStore) SaveTask(_ context.Context, familyID string, t *domain.Task, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Tasks[t.ID] = *t
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "tasks", action, actor, fmt.Sprintf("To-Do %s diperbarui", t.Title))
	return nil
}

func (s *MemoryStore) ListShoppingItems(_ context.Context, familyID string, includeDeleted bool) ([]domain.ShoppingItem, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.ShoppingItem, 0, len(fd.ShoppingItems))
	for _, it := range fd.ShoppingItems {
		if !includeDeleted && it.DeletedAt != nil {
			continue
		}
		out = append(out, it)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Checked != out[j].Checked {
			return !out[i].Checked
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}

func (s *MemoryStore) SaveShoppingItem(_ context.Context, familyID string, it *domain.ShoppingItem, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.ShoppingItems[it.ID] = *it
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "shoppingItems", action, actor, fmt.Sprintf("Belanja: %s", it.Name))
	return nil
}

func (s *MemoryStore) ListLinks(_ context.Context, familyID string, includeDeleted bool) ([]domain.LinkItem, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.LinkItem, 0, len(fd.Links))
	for _, l := range fd.Links {
		if !includeDeleted && l.DeletedAt != nil {
			continue
		}
		out = append(out, l)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Title < out[j].Title })
	return out, nil
}

func (s *MemoryStore) SaveLink(_ context.Context, familyID string, l *domain.LinkItem, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Links[l.ID] = *l
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "links", action, actor, fmt.Sprintf("Link penting: %s", l.Title))
	return nil
}

// --- Maintenance ---

func (s *MemoryStore) ListVehicles(_ context.Context, familyID string, includeDeleted bool) ([]domain.Vehicle, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Vehicle, 0, len(fd.Vehicles))
	for _, v := range fd.Vehicles {
		if !includeDeleted && v.DeletedAt != nil {
			continue
		}
		out = append(out, v)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (s *MemoryStore) GetVehicle(_ context.Context, familyID, id string) (*domain.Vehicle, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	v, ok := fd.Vehicles[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &v, nil
}

func (s *MemoryStore) SaveVehicle(_ context.Context, familyID string, v *domain.Vehicle, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Vehicles[v.ID] = *v
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "vehicles", action, actor, fmt.Sprintf("Kendaraan %s diperbarui", v.Name))
	return nil
}

func (s *MemoryStore) ListServiceLogs(_ context.Context, familyID string, includeDeleted bool) ([]domain.ServiceLog, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.ServiceLog, 0, len(fd.ServiceLogs))
	for _, sl := range fd.ServiceLogs {
		if !includeDeleted && sl.DeletedAt != nil {
			continue
		}
		out = append(out, sl)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ServiceDate > out[j].ServiceDate })
	return out, nil
}

func (s *MemoryStore) SaveServiceLog(_ context.Context, familyID string, sl *domain.ServiceLog, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.ServiceLogs[sl.ID] = *sl
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "serviceLogs", action, actor, fmt.Sprintf("Riwayat servis %s ditambahkan", sl.VehicleName))
	return nil
}

func (s *MemoryStore) ListHomeAssets(_ context.Context, familyID string, includeDeleted bool) ([]domain.HomeAsset, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.HomeAsset, 0, len(fd.HomeAssets))
	for _, h := range fd.HomeAssets {
		if !includeDeleted && h.DeletedAt != nil {
			continue
		}
		out = append(out, h)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (s *MemoryStore) SaveHomeAsset(_ context.Context, familyID string, h *domain.HomeAsset, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.HomeAssets[h.ID] = *h
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "homeAssets", action, actor, fmt.Sprintf("Aset rumah %s diperbarui", h.Name))
	return nil
}

// --- Berdua ---

func (s *MemoryStore) ListJournals(_ context.Context, familyID string, includeDeleted bool) ([]domain.Journal, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Journal, 0, len(fd.Journals))
	for _, j := range fd.Journals {
		if !includeDeleted && j.DeletedAt != nil {
			continue
		}
		out = append(out, j)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date > out[j].Date })
	return out, nil
}

func (s *MemoryStore) SaveJournal(_ context.Context, familyID string, j *domain.Journal, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Journals[j.ID] = *j
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "journals", action, actor, fmt.Sprintf("Jurnal baru dari %s", j.AuthorName))
	return nil
}

func (s *MemoryStore) ListTimeline(_ context.Context, familyID string, includeDeleted bool) ([]domain.TimelineItem, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.TimelineItem, 0, len(fd.Timeline))
	for _, t := range fd.Timeline {
		if !includeDeleted && t.DeletedAt != nil {
			continue
		}
		out = append(out, t)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date > out[j].Date })
	return out, nil
}

func (s *MemoryStore) SaveTimeline(_ context.Context, familyID string, t *domain.TimelineItem, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Timeline[t.ID] = *t
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "timeline", action, actor, fmt.Sprintf("Momen baru: %s", t.Title))
	return nil
}

func (s *MemoryStore) ListApprovals(_ context.Context, familyID string, includeDeleted bool) ([]domain.Approval, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Approval, 0, len(fd.Approvals))
	for _, a := range fd.Approvals {
		if !includeDeleted && a.DeletedAt != nil {
			continue
		}
		out = append(out, a)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out, nil
}

func (s *MemoryStore) GetApproval(_ context.Context, familyID, id string) (*domain.Approval, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	a, ok := fd.Approvals[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &a, nil
}

func (s *MemoryStore) SaveApproval(_ context.Context, familyID string, a *domain.Approval, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Approvals[a.ID] = *a
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "approvals", action, actor, fmt.Sprintf("Persetujuan: %s (%s)", a.Title, a.Status))
	return nil
}

func (s *MemoryStore) ListSplits(_ context.Context, familyID string, includeDeleted bool) ([]domain.SplitExpense, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.SplitExpense, 0, len(fd.Splits))
	for _, sp := range fd.Splits {
		if !includeDeleted && sp.DeletedAt != nil {
			continue
		}
		out = append(out, sp)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date > out[j].Date })
	return out, nil
}

func (s *MemoryStore) GetSplit(_ context.Context, familyID, id string) (*domain.SplitExpense, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	sp, ok := fd.Splits[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &sp, nil
}

func (s *MemoryStore) SaveSplit(_ context.Context, familyID string, sp *domain.SplitExpense, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	fd.Splits[sp.ID] = *sp
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "splits", action, actor, fmt.Sprintf("Split biaya: %s", sp.Title))
	return nil
}

// --- Private (Strictly Owner Scoped) ---

func (s *MemoryStore) ListPrivateItems(_ context.Context, uid string) ([]domain.PrivateItem, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	m := s.private[uid]
	out := make([]domain.PrivateItem, 0, len(m))
	for _, it := range m {
		if it.DeletedAt != nil {
			continue
		}
		out = append(out, it)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out, nil
}

func (s *MemoryStore) SavePrivateItem(_ context.Context, uid string, item *domain.PrivateItem) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.private[uid] == nil {
		s.private[uid] = make(map[string]domain.PrivateItem)
	}
	cp := *item
	cp.UID = uid
	cp.Content = "" // never store plaintext in memory store
	s.private[uid][cp.ID] = cp
	s.persistLocked()
	return nil
}

func (s *MemoryStore) DeletePrivateItem(_ context.Context, uid, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	m := s.private[uid]
	if m == nil {
		return ErrNotFound
	}
	it, ok := m[id]
	if !ok {
		return ErrNotFound
	}
	now := time.Now()
	it.DeletedAt = &now
	m[id] = it
	s.persistLocked()
	return nil
}

// --- Trash & Restore ---

func (s *MemoryStore) ListTrash(_ context.Context, familyID string) ([]domain.TrashEntry, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.TrashEntry, 0)
	for _, x := range fd.Transactions {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "transactions", ID: x.ID, Label: fmt.Sprintf("%s — %s", x.Category, x.Note), Amount: x.AmountIDR, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.Wallets {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "wallets", ID: x.ID, Label: x.Name, Amount: x.BalanceIDR, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.Bills {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "bills", ID: x.ID, Label: x.Name, Amount: x.Amount, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.Debts {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "debts", ID: x.ID, Label: x.Name, Amount: x.RemainingAmount, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.Goals {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "goals", ID: x.ID, Label: x.Name, Amount: x.TargetAmount, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.Assets {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "assets", ID: x.ID, Label: x.Name, Amount: x.ValueAmount, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.Events {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "events", ID: x.ID, Label: x.Title, Amount: x.BudgetAmount, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.Tasks {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "tasks", ID: x.ID, Label: x.Title, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.ShoppingItems {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "shoppingItems", ID: x.ID, Label: x.Name, Amount: x.EstimatedPrice, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.Vehicles {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "vehicles", ID: x.ID, Label: x.Name, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.HomeAssets {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "homeAssets", ID: x.ID, Label: x.Name, DeletedAt: *x.DeletedAt})
		}
	}
	for _, x := range fd.Journals {
		if x.DeletedAt != nil {
			out = append(out, domain.TrashEntry{Collection: "journals", ID: x.ID, Label: x.Title, DeletedAt: *x.DeletedAt})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].DeletedAt.After(out[j].DeletedAt) })
	return out, nil
}

func (s *MemoryStore) RestoreItem(ctx context.Context, familyID, collection, id string, actor *domain.Member) error {
	if collection == "transactions" {
		return s.RestoreTransactionAtomic(ctx, familyID, id, actor)
	}
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	found := false
	switch collection {
	case "wallets":
		if x, ok := fd.Wallets[id]; ok {
			x.DeletedAt = nil
			fd.Wallets[id] = x
			found = true
		}
	case "bills":
		if x, ok := fd.Bills[id]; ok {
			x.DeletedAt = nil
			fd.Bills[id] = x
			found = true
		}
	case "debts":
		if x, ok := fd.Debts[id]; ok {
			x.DeletedAt = nil
			fd.Debts[id] = x
			found = true
		}
	case "goals":
		if x, ok := fd.Goals[id]; ok {
			x.DeletedAt = nil
			fd.Goals[id] = x
			found = true
		}
	case "assets":
		if x, ok := fd.Assets[id]; ok {
			x.DeletedAt = nil
			fd.Assets[id] = x
			found = true
		}
	case "events":
		if x, ok := fd.Events[id]; ok {
			x.DeletedAt = nil
			fd.Events[id] = x
			found = true
		}
	case "tasks":
		if x, ok := fd.Tasks[id]; ok {
			x.DeletedAt = nil
			fd.Tasks[id] = x
			found = true
		}
	case "shoppingItems":
		if x, ok := fd.ShoppingItems[id]; ok {
			x.DeletedAt = nil
			fd.ShoppingItems[id] = x
			found = true
		}
	case "vehicles":
		if x, ok := fd.Vehicles[id]; ok {
			x.DeletedAt = nil
			fd.Vehicles[id] = x
			found = true
		}
	case "homeAssets":
		if x, ok := fd.HomeAssets[id]; ok {
			x.DeletedAt = nil
			fd.HomeAssets[id] = x
			found = true
		}
	case "journals":
		if x, ok := fd.Journals[id]; ok {
			x.DeletedAt = nil
			fd.Journals[id] = x
			found = true
		}
	default:
		s.mu.Unlock()
		return fmt.Errorf("koleksi tidak didukung: %s", collection)
	}
	if !found {
		s.mu.Unlock()
		return ErrNotFound
	}
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, collection, "restore", actor, "Data berhasil dipulihkan")
	return nil
}

// --- Si Kecil (Tahap 1: Children & Pregnancy Visits) ---

func (s *MemoryStore) ListChildren(_ context.Context, familyID string, includeDeleted bool) ([]domain.Child, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Child, 0, len(fd.Children))
	for _, ch := range fd.Children {
		if includeDeleted || ch.DeletedAt == nil {
			out = append(out, ch)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.Before(out[j].CreatedAt) })
	return out, nil
}

func (s *MemoryStore) GetChild(_ context.Context, familyID, childID string) (*domain.Child, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	ch, ok := fd.Children[childID]
	if !ok || ch.DeletedAt != nil {
		return nil, ErrNotFound
	}
	cp := ch
	return &cp, nil
}

func (s *MemoryStore) SaveChild(_ context.Context, familyID string, ch *domain.Child, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.Children == nil {
		fd.Children = make(map[string]domain.Child)
	}
	fd.Children[ch.ID] = *ch
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "children", action, actor, fmt.Sprintf("Profil Si Kecil %s diperbarui", ch.Name))
	return nil
}

func (s *MemoryStore) ListPregnancyVisits(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.PregnancyVisit, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byVisit := fd.PregnancyVisits[childID]
	out := make([]domain.PregnancyVisit, 0, len(byVisit))
	for _, v := range byVisit {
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

func (s *MemoryStore) SavePregnancyVisit(_ context.Context, familyID, childID string, v *domain.PregnancyVisit, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.PregnancyVisits == nil {
		fd.PregnancyVisits = make(map[string]map[string]domain.PregnancyVisit)
	}
	if fd.PregnancyVisits[childID] == nil {
		fd.PregnancyVisits[childID] = make(map[string]domain.PregnancyVisit)
	}
	fd.PregnancyVisits[childID][v.ID] = *v
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "pregnancyVisits", action, actor, fmt.Sprintf("Jadwal kontrol kehamilan %s", v.VisitDate))
	return nil
}

// --- Si Kecil (Tahap 2: Activities & ASIP Stock FIFO) ---

func (s *MemoryStore) ListChildActivities(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildActivity, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byAct := fd.ChildActivities[childID]
	out := make([]domain.ChildActivity, 0, len(byAct))
	for _, a := range byAct {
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

func (s *MemoryStore) FindChildActivityByClientEventID(_ context.Context, familyID, childID, clientEventID string) (*domain.ChildActivity, error) {
	if clientEventID == "" {
		return nil, ErrNotFound
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	for _, a := range fd.ChildActivities[childID] {
		if a.ClientEventID == clientEventID {
			cp := a
			return &cp, nil
		}
	}
	return nil, ErrNotFound
}

func (s *MemoryStore) SaveChildActivity(_ context.Context, familyID, childID string, act *domain.ChildActivity, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.ChildActivities == nil {
		fd.ChildActivities = make(map[string]map[string]domain.ChildActivity)
	}
	if fd.ChildActivities[childID] == nil {
		fd.ChildActivities[childID] = make(map[string]domain.ChildActivity)
	}
	fd.ChildActivities[childID][act.ID] = *act
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "activities", action, actor, fmt.Sprintf("Aktivitas Si Kecil: %s", act.Kind))
	return nil
}

func (s *MemoryStore) ListMilkStock(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.MilkStockBatch, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byBatch := fd.MilkStock[childID]
	out := make([]domain.MilkStockBatch, 0, len(byBatch))
	for _, b := range byBatch {
		if includeDeleted || b.DeletedAt == nil {
			out = append(out, b)
		}
	}
	// FIFO order: available batches oldest first, then used batches newest first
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

func (s *MemoryStore) SaveMilkStock(_ context.Context, familyID, childID string, batch *domain.MilkStockBatch, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.MilkStock == nil {
		fd.MilkStock = make(map[string]map[string]domain.MilkStockBatch)
	}
	if fd.MilkStock[childID] == nil {
		fd.MilkStock[childID] = make(map[string]domain.MilkStockBatch)
	}
	fd.MilkStock[childID][batch.ID] = *batch
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "milkStock", action, actor, fmt.Sprintf("Stok ASIP diperbarui (%d ml)", batch.RemainingMl))
	return nil
}

// --- Si Kecil (Tahap 3: Growth & Immunizations) ---

func (s *MemoryStore) ListGrowthRecords(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.GrowthRecord, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byRec := fd.GrowthRecords[childID]
	out := make([]domain.GrowthRecord, 0, len(byRec))
	for _, r := range byRec {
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

func (s *MemoryStore) SaveGrowthRecord(_ context.Context, familyID, childID string, rec *domain.GrowthRecord, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.GrowthRecords == nil {
		fd.GrowthRecords = make(map[string]map[string]domain.GrowthRecord)
	}
	if fd.GrowthRecords[childID] == nil {
		fd.GrowthRecords[childID] = make(map[string]domain.GrowthRecord)
	}
	fd.GrowthRecords[childID][rec.ID] = *rec
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "growth", action, actor, fmt.Sprintf("Pengukuran tumbuh kembang (%s)", rec.MeasuredAt))
	return nil
}

func (s *MemoryStore) ListImmunizations(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.ImmunizationRecord, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byImm := fd.Immunizations[childID]
	out := make([]domain.ImmunizationRecord, 0, len(byImm))
	for _, im := range byImm {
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

func (s *MemoryStore) SaveImmunization(_ context.Context, familyID, childID string, imm *domain.ImmunizationRecord, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.Immunizations == nil {
		fd.Immunizations = make(map[string]map[string]domain.ImmunizationRecord)
	}
	if fd.Immunizations[childID] == nil {
		fd.Immunizations[childID] = make(map[string]domain.ImmunizationRecord)
	}
	fd.Immunizations[childID][imm.ID] = *imm
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "immunizations", action, actor, fmt.Sprintf("Imunisasi: %s", imm.VaccineName))
	return nil
}

// --- Si Kecil (Tahap 4: Meals, Milestones, Health Records & Documents) ---

func (s *MemoryStore) ListChildMeals(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildMeal, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byID := fd.ChildMeals[childID]
	out := make([]domain.ChildMeal, 0, len(byID))
	for _, m := range byID {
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

func (s *MemoryStore) SaveChildMeal(_ context.Context, familyID, childID string, m *domain.ChildMeal, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.ChildMeals == nil {
		fd.ChildMeals = make(map[string]map[string]domain.ChildMeal)
	}
	if fd.ChildMeals[childID] == nil {
		fd.ChildMeals[childID] = make(map[string]domain.ChildMeal)
	}
	fd.ChildMeals[childID][m.ID] = *m
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "meals", action, actor, fmt.Sprintf("MPASI: %s", m.Title))
	return nil
}

func (s *MemoryStore) ListChildMilestones(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildMilestone, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byID := fd.ChildMilestones[childID]
	out := make([]domain.ChildMilestone, 0, len(byID))
	for _, ms := range byID {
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

func (s *MemoryStore) SaveChildMilestone(_ context.Context, familyID, childID string, ms *domain.ChildMilestone, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.ChildMilestones == nil {
		fd.ChildMilestones = make(map[string]map[string]domain.ChildMilestone)
	}
	if fd.ChildMilestones[childID] == nil {
		fd.ChildMilestones[childID] = make(map[string]domain.ChildMilestone)
	}
	fd.ChildMilestones[childID][ms.ID] = *ms
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "milestones", action, actor, fmt.Sprintf("Momen Si Kecil: %s", ms.Title))
	return nil
}

func (s *MemoryStore) ListChildHealthRecords(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildHealthRecord, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byID := fd.ChildHealthRecords[childID]
	out := make([]domain.ChildHealthRecord, 0, len(byID))
	for _, hr := range byID {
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

func (s *MemoryStore) SaveChildHealthRecord(_ context.Context, familyID, childID string, hr *domain.ChildHealthRecord, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.ChildHealthRecords == nil {
		fd.ChildHealthRecords = make(map[string]map[string]domain.ChildHealthRecord)
	}
	if fd.ChildHealthRecords[childID] == nil {
		fd.ChildHealthRecords[childID] = make(map[string]domain.ChildHealthRecord)
	}
	fd.ChildHealthRecords[childID][hr.ID] = *hr
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "healthRecords", action, actor, fmt.Sprintf("Kesehatan Si Kecil: %s", hr.Title))
	return nil
}

func (s *MemoryStore) ListChildDocuments(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildDocument, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byID := fd.ChildDocuments[childID]
	out := make([]domain.ChildDocument, 0, len(byID))
	for _, d := range byID {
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

func (s *MemoryStore) SaveChildDocument(_ context.Context, familyID, childID string, doc *domain.ChildDocument, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.ChildDocuments == nil {
		fd.ChildDocuments = make(map[string]map[string]domain.ChildDocument)
	}
	if fd.ChildDocuments[childID] == nil {
		fd.ChildDocuments[childID] = make(map[string]domain.ChildDocument)
	}
	fd.ChildDocuments[childID][doc.ID] = *doc
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "documents", action, actor, fmt.Sprintf("Dokumen Si Kecil: %s", doc.Title))
	return nil
}

// --- Si Kecil (Tahap 3: Reminders & Private User Notifications/Devices) ---

func (s *MemoryStore) ListChildReminders(_ context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildReminder, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byID := fd.ChildReminders[childID]
	out := make([]domain.ChildReminder, 0, len(byID))
	for _, r := range byID {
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

func (s *MemoryStore) GetChildReminder(_ context.Context, familyID, childID, reminderID string) (*domain.ChildReminder, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		return nil, err
	}
	byID := fd.ChildReminders[childID]
	if byID == nil {
		return nil, ErrNotFound
	}
	rem, ok := byID[reminderID]
	if !ok || rem.DeletedAt != nil {
		return nil, ErrNotFound
	}
	cp := rem
	return &cp, nil
}

func (s *MemoryStore) SaveChildReminder(_ context.Context, familyID, childID string, rem *domain.ChildReminder, actor *domain.Member, action string) error {
	s.mu.Lock()
	fd, err := s.getFamLocked(familyID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	if fd.ChildReminders == nil {
		fd.ChildReminders = make(map[string]map[string]domain.ChildReminder)
	}
	if fd.ChildReminders[childID] == nil {
		fd.ChildReminders[childID] = make(map[string]domain.ChildReminder)
	}
	fd.ChildReminders[childID][rem.ID] = *rem
	s.persistLocked()
	s.mu.Unlock()
	s.publish(familyID, "reminders", action, actor, fmt.Sprintf("Pengingat Si Kecil: %s", rem.Title))
	return nil
}

func (s *MemoryStore) GetNotificationPrefs(_ context.Context, uid string) (*domain.NotificationPreferences, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	prefs, ok := s.notificationPrefs[uid]
	if !ok {
		return nil, ErrNotFound
	}
	cp := prefs
	if prefs.Categories != nil {
		cp.Categories = make(map[string]bool, len(prefs.Categories))
		for k, v := range prefs.Categories {
			cp.Categories[k] = v
		}
	}
	return &cp, nil
}

func (s *MemoryStore) SaveNotificationPrefs(_ context.Context, uid string, prefs *domain.NotificationPreferences) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.notificationPrefs == nil {
		s.notificationPrefs = make(map[string]domain.NotificationPreferences)
	}
	cp := *prefs
	if prefs.Categories != nil {
		cp.Categories = make(map[string]bool, len(prefs.Categories))
		for k, v := range prefs.Categories {
			cp.Categories[k] = v
		}
	}
	s.notificationPrefs[uid] = cp
	s.persistLocked()
	return nil
}

func (s *MemoryStore) ListDeviceTokens(_ context.Context, uid string) ([]domain.DeviceToken, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	byID := s.deviceTokens[uid]
	out := make([]domain.DeviceToken, 0, len(byID))
	for _, dt := range byID {
		out = append(out, dt)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt.After(out[j].UpdatedAt) })
	return out, nil
}

func (s *MemoryStore) SaveDeviceToken(_ context.Context, uid string, dt *domain.DeviceToken) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.deviceTokens == nil {
		s.deviceTokens = make(map[string]map[string]domain.DeviceToken)
	}
	if s.deviceTokens[uid] == nil {
		s.deviceTokens[uid] = make(map[string]domain.DeviceToken)
	}
	s.deviceTokens[uid][dt.DeviceID] = *dt
	s.persistLocked()
	return nil
}

func (s *MemoryStore) DeleteDeviceToken(_ context.Context, uid, deviceID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if byID := s.deviceTokens[uid]; byID != nil {
		delete(byID, deviceID)
		s.persistLocked()
	}
	return nil
}

func (s *MemoryStore) ListNotifications(_ context.Context, uid string, limit int) ([]domain.InAppNotification, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	byID := s.notifications[uid]
	out := make([]domain.InAppNotification, 0, len(byID))
	for _, n := range byID {
		out = append(out, n)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

func (s *MemoryStore) GetNotification(_ context.Context, uid, notifID string) (*domain.InAppNotification, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	byID := s.notifications[uid]
	if byID == nil {
		return nil, ErrNotFound
	}
	n, ok := byID[notifID]
	if !ok {
		return nil, ErrNotFound
	}
	cp := n
	return &cp, nil
}

func (s *MemoryStore) SaveNotification(_ context.Context, uid string, n *domain.InAppNotification) error {
	s.mu.Lock()
	if s.notifications == nil {
		s.notifications = make(map[string]map[string]domain.InAppNotification)
	}
	if s.notifications[uid] == nil {
		s.notifications[uid] = make(map[string]domain.InAppNotification)
	}
	cp := *n
	cp.UID = uid
	s.notifications[uid][cp.ID] = cp
	famID := cp.FamilyID
	s.persistLocked()
	s.mu.Unlock()
	if famID != "" {
		s.publish(famID, "notifications", "update", nil, "")
	}
	return nil
}
