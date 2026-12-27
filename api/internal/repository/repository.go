package repository

import (
	"context"
	"errors"

	"ayfa-api/internal/domain"
)

var (
	ErrNotFound  = errors.New("data tidak ditemukan")
	ErrDuplicate = errors.New("data sudah ada")
	ErrForbidden = errors.New("akses ditolak")
)

// Store defines the persistence contract shared by MemoryStore (dev) and FirestoreStore (prod).
// Every family mutation enforces familyId scoping and publishes real-time sync events.
type Store interface {
	// Users & Onboarding
	GetUser(ctx context.Context, uid string) (*domain.User, error)
	GetUserByEmail(ctx context.Context, email string) (*domain.User, error)
	SaveUser(ctx context.Context, user *domain.User) error
	ListDevUsers(ctx context.Context) ([]domain.User, error)

	// Families, Members & Invites
	CreateFamily(ctx context.Context, fam *domain.Family, founder *domain.Member) error
	GetFamily(ctx context.Context, familyID string) (*domain.Family, error)
	ListAllFamilyIDs(ctx context.Context) ([]string, error)
	UpdateFamily(ctx context.Context, fam *domain.Family) error
	IsFamilyMember(ctx context.Context, familyID, uid string) (bool, error)
	ListMembers(ctx context.Context, familyID string) ([]domain.Member, error)
	AddMember(ctx context.Context, familyID string, m *domain.Member) error
	UpdateMemberProfile(ctx context.Context, familyID, uid, displayName, role, avatarURL string) error
	CreateInvite(ctx context.Context, familyID string, inv *domain.Invite) error
	ListInvites(ctx context.Context, familyID string) ([]domain.Invite, error)
	FindInviteByCode(ctx context.Context, code string) (*domain.Invite, error)
	UpdateInvite(ctx context.Context, familyID string, inv *domain.Invite) error

	// Wallets
	ListWallets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Wallet, error)
	GetWallet(ctx context.Context, familyID, id string) (*domain.Wallet, error)
	SaveWallet(ctx context.Context, familyID string, w *domain.Wallet, actor *domain.Member, action string) error

	// Transactions (atomic balance updates)
	ListTransactions(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Transaction, error)
	FindTransactionByClientTxID(ctx context.Context, familyID, clientTxID string) (*domain.Transaction, error)
	CreateTransactionAtomic(ctx context.Context, familyID string, tx *domain.Transaction, actor *domain.Member) (*domain.Transaction, bool, error)
	UpdateTransactionAtomic(ctx context.Context, familyID string, updated *domain.Transaction, actor *domain.Member) (*domain.Transaction, error)
	SoftDeleteTransactionAtomic(ctx context.Context, familyID, id string, actor *domain.Member) error
	RestoreTransactionAtomic(ctx context.Context, familyID, id string, actor *domain.Member) error

	// Budgets
	ListBudgets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Budget, error)
	SaveBudget(ctx context.Context, familyID string, b *domain.Budget, actor *domain.Member, action string) error

	// Bills
	ListBills(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Bill, error)
	GetBill(ctx context.Context, familyID, id string) (*domain.Bill, error)
	SaveBill(ctx context.Context, familyID string, b *domain.Bill, actor *domain.Member, action string) error

	// Debts
	ListDebts(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Debt, error)
	GetDebt(ctx context.Context, familyID, id string) (*domain.Debt, error)
	SaveDebt(ctx context.Context, familyID string, d *domain.Debt, actor *domain.Member, action string) error

	// Goals
	ListGoals(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Goal, error)
	GetGoal(ctx context.Context, familyID, id string) (*domain.Goal, error)
	SaveGoal(ctx context.Context, familyID string, g *domain.Goal, actor *domain.Member, action string) error

	// Assets
	ListAssets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Asset, error)
	SaveAsset(ctx context.Context, familyID string, a *domain.Asset, actor *domain.Member, action string) error

	// Calendar
	ListEvents(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Event, error)
	SaveEvent(ctx context.Context, familyID string, e *domain.Event, actor *domain.Member, action string) error
	ListTasks(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Task, error)
	SaveTask(ctx context.Context, familyID string, t *domain.Task, actor *domain.Member, action string) error
	ListShoppingItems(ctx context.Context, familyID string, includeDeleted bool) ([]domain.ShoppingItem, error)
	SaveShoppingItem(ctx context.Context, familyID string, s *domain.ShoppingItem, actor *domain.Member, action string) error
	ListLinks(ctx context.Context, familyID string, includeDeleted bool) ([]domain.LinkItem, error)
	SaveLink(ctx context.Context, familyID string, l *domain.LinkItem, actor *domain.Member, action string) error

	// Maintenance
	ListVehicles(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Vehicle, error)
	GetVehicle(ctx context.Context, familyID, id string) (*domain.Vehicle, error)
	SaveVehicle(ctx context.Context, familyID string, v *domain.Vehicle, actor *domain.Member, action string) error
	ListServiceLogs(ctx context.Context, familyID string, includeDeleted bool) ([]domain.ServiceLog, error)
	SaveServiceLog(ctx context.Context, familyID string, s *domain.ServiceLog, actor *domain.Member, action string) error
	ListHomeAssets(ctx context.Context, familyID string, includeDeleted bool) ([]domain.HomeAsset, error)
	SaveHomeAsset(ctx context.Context, familyID string, h *domain.HomeAsset, actor *domain.Member, action string) error

	// Berdua (Shared Couple Data)
	ListJournals(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Journal, error)
	SaveJournal(ctx context.Context, familyID string, j *domain.Journal, actor *domain.Member, action string) error
	ListTimeline(ctx context.Context, familyID string, includeDeleted bool) ([]domain.TimelineItem, error)
	SaveTimeline(ctx context.Context, familyID string, t *domain.TimelineItem, actor *domain.Member, action string) error
	ListApprovals(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Approval, error)
	GetApproval(ctx context.Context, familyID, id string) (*domain.Approval, error)
	SaveApproval(ctx context.Context, familyID string, a *domain.Approval, actor *domain.Member, action string) error
	ListSplits(ctx context.Context, familyID string, includeDeleted bool) ([]domain.SplitExpense, error)
	GetSplit(ctx context.Context, familyID, id string) (*domain.SplitExpense, error)
	SaveSplit(ctx context.Context, familyID string, s *domain.SplitExpense, actor *domain.Member, action string) error

	// Si Kecil (Tahap 1: Children & Pregnancy Visits)
	ListChildren(ctx context.Context, familyID string, includeDeleted bool) ([]domain.Child, error)
	GetChild(ctx context.Context, familyID, childID string) (*domain.Child, error)
	SaveChild(ctx context.Context, familyID string, ch *domain.Child, actor *domain.Member, action string) error
	ListPregnancyVisits(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.PregnancyVisit, error)
	SavePregnancyVisit(ctx context.Context, familyID, childID string, v *domain.PregnancyVisit, actor *domain.Member, action string) error

	// Si Kecil (Tahap 2: Activities & ASIP Stock FIFO)
	ListChildActivities(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildActivity, error)
	FindChildActivityByClientEventID(ctx context.Context, familyID, childID, clientEventID string) (*domain.ChildActivity, error)
	SaveChildActivity(ctx context.Context, familyID, childID string, act *domain.ChildActivity, actor *domain.Member, action string) error
	ListMilkStock(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.MilkStockBatch, error)
	SaveMilkStock(ctx context.Context, familyID, childID string, batch *domain.MilkStockBatch, actor *domain.Member, action string) error

	// Si Kecil (Tahap 3: Growth & Immunizations)
	ListGrowthRecords(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.GrowthRecord, error)
	SaveGrowthRecord(ctx context.Context, familyID, childID string, rec *domain.GrowthRecord, actor *domain.Member, action string) error
	ListImmunizations(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ImmunizationRecord, error)
	SaveImmunization(ctx context.Context, familyID, childID string, imm *domain.ImmunizationRecord, actor *domain.Member, action string) error

	// Si Kecil (Tahap 4: Meals, Milestones, Health Records & Documents)
	ListChildMeals(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildMeal, error)
	SaveChildMeal(ctx context.Context, familyID, childID string, m *domain.ChildMeal, actor *domain.Member, action string) error
	ListChildMilestones(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildMilestone, error)
	SaveChildMilestone(ctx context.Context, familyID, childID string, ms *domain.ChildMilestone, actor *domain.Member, action string) error
	ListChildHealthRecords(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildHealthRecord, error)
	SaveChildHealthRecord(ctx context.Context, familyID, childID string, hr *domain.ChildHealthRecord, actor *domain.Member, action string) error
	ListChildDocuments(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildDocument, error)
	SaveChildDocument(ctx context.Context, familyID, childID string, doc *domain.ChildDocument, actor *domain.Member, action string) error

	// Si Kecil (Tahap 3: Reminders & Private User Notifications/Devices)
	ListChildReminders(ctx context.Context, familyID, childID string, includeDeleted bool) ([]domain.ChildReminder, error)
	GetChildReminder(ctx context.Context, familyID, childID, reminderID string) (*domain.ChildReminder, error)
	SaveChildReminder(ctx context.Context, familyID, childID string, rem *domain.ChildReminder, actor *domain.Member, action string) error
	GetNotificationPrefs(ctx context.Context, uid string) (*domain.NotificationPreferences, error)
	SaveNotificationPrefs(ctx context.Context, uid string, prefs *domain.NotificationPreferences) error
	ListDeviceTokens(ctx context.Context, uid string) ([]domain.DeviceToken, error)
	SaveDeviceToken(ctx context.Context, uid string, dt *domain.DeviceToken) error
	DeleteDeviceToken(ctx context.Context, uid, deviceID string) error
	ListNotifications(ctx context.Context, uid string, limit int) ([]domain.InAppNotification, error)
	GetNotification(ctx context.Context, uid, notifID string) (*domain.InAppNotification, error)
	SaveNotification(ctx context.Context, uid string, n *domain.InAppNotification) error

	// Private (strictly scoped to owner uid)
	ListPrivateItems(ctx context.Context, uid string) ([]domain.PrivateItem, error)
	SavePrivateItem(ctx context.Context, uid string, item *domain.PrivateItem) error
	DeletePrivateItem(ctx context.Context, uid, id string) error

	// Trash / Soft Delete Restore
	ListTrash(ctx context.Context, familyID string) ([]domain.TrashEntry, error)
	RestoreItem(ctx context.Context, familyID, collection, id string, actor *domain.Member) error

	// Real-time event broker for dev mode SSE
	Subscribe(familyID string) (<-chan domain.SyncEvent, func())
}
