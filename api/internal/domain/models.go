package domain

import "time"

// UserPreferences stores UI preferences for an individual user.
type UserPreferences struct {
	Theme      string `json:"theme" firestore:"theme"` // "light" | "dark"
	SimpleMode bool   `json:"simpleMode" firestore:"simpleMode"`
}

// User represents an account profile stored at users/{uid}.
type User struct {
	UID               string          `json:"uid" firestore:"uid"`
	Email             string          `json:"email" firestore:"email"`
	DisplayName       string          `json:"displayName" firestore:"displayName"`
	Role              string          `json:"role" firestore:"role"` // "Suami" | "Istri" | "Anggota"
	FamilyID          string          `json:"familyId" firestore:"familyId"`
	PINHash           string          `json:"-" firestore:"pinHash"`
	HasPIN            bool            `json:"hasPin" firestore:"-"`
	PINFailedAttempts int             `json:"-" firestore:"pinFailedAttempts"`
	PINLockedUntil    *time.Time      `json:"-" firestore:"pinLockedUntil"`
	FCMTokens         []string        `json:"fcmTokens,omitempty" firestore:"fcmTokens"`
	Preferences       UserPreferences `json:"preferences" firestore:"preferences"`
	CreatedAt         time.Time       `json:"createdAt" firestore:"createdAt"`
}

// Family represents a shared family workspace stored at families/{familyId}.
type Family struct {
	ID                   string    `json:"id" firestore:"id"`
	Name                 string    `json:"name" firestore:"name"`
	Timezone             string    `json:"timezone" firestore:"timezone"` // default Asia/Jakarta
	Currency             string    `json:"currency" firestore:"currency"` // default IDR
	AllocationNeedsPct   int64     `json:"allocationNeedsPct" firestore:"allocationNeedsPct"`
	AllocationWantsPct   int64     `json:"allocationWantsPct" firestore:"allocationWantsPct"`
	AllocationSavingsPct int64     `json:"allocationSavingsPct" firestore:"allocationSavingsPct"`
	CreatedBy            string    `json:"createdBy" firestore:"createdBy"`
	CreatedAt            time.Time `json:"createdAt" firestore:"createdAt"`
}

type Member struct {
	UID         string    `json:"uid" firestore:"uid"`
	DisplayName string    `json:"displayName" firestore:"displayName"`
	Email       string    `json:"email" firestore:"email"`
	Role        string    `json:"role" firestore:"role"`
	JoinedAt    time.Time `json:"joinedAt" firestore:"joinedAt"`
}

type Invite struct {
	ID           string    `json:"id" firestore:"id"`
	Code         string    `json:"code" firestore:"code"`
	FamilyID     string    `json:"familyId" firestore:"familyId"`
	FamilyName   string    `json:"familyName" firestore:"familyName"`
	InvitedEmail string    `json:"invitedEmail" firestore:"invitedEmail"`
	CreatedBy    string    `json:"createdBy" firestore:"createdBy"`
	Status       string    `json:"status" firestore:"status"` // "pending" | "accepted" | "expired"
	ExpiresAt    time.Time `json:"expiresAt" firestore:"expiresAt"`
	CreatedAt    time.Time `json:"createdAt" firestore:"createdAt"`
}

// Wallet stores monetary balances strictly as integers (IDR or minor currency units).
type Wallet struct {
	ID         string     `json:"id" firestore:"id"`
	Name       string     `json:"name" firestore:"name"`
	Type       string     `json:"type" firestore:"type"` // cash | bank | ewallet | investment | credit
	Currency   string     `json:"currency" firestore:"currency"`
	Balance    int64      `json:"balance" firestore:"balance"`
	RateToIDR  int64      `json:"rateToIdr" firestore:"rateToIdr"` // 1 for IDR, e.g. 16000 for USD (per major unit)
	BalanceIDR int64      `json:"balanceIdr" firestore:"balanceIdr"`
	IsLiquid   bool       `json:"isLiquid" firestore:"isLiquid"`
	Book       string     `json:"book" firestore:"book"` // keluarga | usaha
	OwnerUID   string     `json:"ownerUid,omitempty" firestore:"ownerUid"`
	DeletedAt  *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt  time.Time  `json:"createdAt" firestore:"createdAt"`
	UpdatedAt  time.Time  `json:"updatedAt" firestore:"updatedAt"`
}

// ComputeBalanceIDR converts a wallet integer balance into integer Rupiah.
// IDR uses rate 1 directly; foreign currencies are stored in minor units (cents, 1/100) so balance * rate / 100.
func ComputeBalanceIDR(amount int64, currency string, rateToIDR int64) int64 {
	if currency == "" || currency == "IDR" {
		return amount
	}
	if rateToIDR <= 0 {
		rateToIDR = 1
	}
	return (amount * rateToIDR) / 100
}

type Transaction struct {
	ID              string     `json:"id" firestore:"id"`
	ClientTxID      string     `json:"clientTxId,omitempty" firestore:"clientTxId"`
	Type            string     `json:"type" firestore:"type"` // income | expense | transfer
	Book            string     `json:"book" firestore:"book"` // keluarga | usaha
	WalletID        string     `json:"walletId" firestore:"walletId"`
	WalletName      string     `json:"walletName,omitempty" firestore:"walletName"`
	ToWalletID      string     `json:"toWalletId,omitempty" firestore:"toWalletId"`
	ToWalletName    string     `json:"toWalletName,omitempty" firestore:"toWalletName"`
	Category        string     `json:"category" firestore:"category"`
	AllocationGroup string     `json:"allocationGroup" firestore:"allocationGroup"` // needs | wants | savings
	Amount          int64      `json:"amount" firestore:"amount"`
	Currency        string     `json:"currency" firestore:"currency"`
	AmountIDR       int64      `json:"amountIdr" firestore:"amountIdr"`
	Note            string     `json:"note" firestore:"note"`
	Date            string     `json:"date" firestore:"date"` // YYYY-MM-DD
	CreatedBy       string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName   string     `json:"createdByName" firestore:"createdByName"`
	ReceiptRef      string     `json:"receiptRef,omitempty" firestore:"receiptRef"`
	DeletedAt       *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt       time.Time  `json:"createdAt" firestore:"createdAt"`
}

type Budget struct {
	ID              string     `json:"id" firestore:"id"`
	Month           string     `json:"month" firestore:"month"` // YYYY-MM
	Category        string     `json:"category" firestore:"category"`
	AllocationGroup string     `json:"allocationGroup" firestore:"allocationGroup"`
	LimitAmount     int64      `json:"limitAmount" firestore:"limitAmount"`
	DeletedAt       *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt       time.Time  `json:"createdAt" firestore:"createdAt"`
}

type Bill struct {
	ID         string     `json:"id" firestore:"id"`
	Name       string     `json:"name" firestore:"name"`
	Category   string     `json:"category" firestore:"category"`
	Amount     int64      `json:"amount" firestore:"amount"`
	DueDay     int        `json:"dueDay" firestore:"dueDay"`
	DueDate    string     `json:"dueDate" firestore:"dueDate"` // YYYY-MM-DD
	Recurrence string     `json:"recurrence" firestore:"recurrence"`
	IsPaid     bool       `json:"isPaid" firestore:"isPaid"`
	PaidMonth  string     `json:"paidMonth,omitempty" firestore:"paidMonth"`
	WalletID   string     `json:"walletId,omitempty" firestore:"walletId"`
	DeletedAt  *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt  time.Time  `json:"createdAt" firestore:"createdAt"`
}

type Debt struct {
	ID                 string     `json:"id" firestore:"id"`
	Name               string     `json:"name" firestore:"name"`
	Kind               string     `json:"kind" firestore:"kind"`           // utang | piutang | cicilan | kpr | kartu_kredit | paylater
	Direction          string     `json:"direction" firestore:"direction"` // owe | owed
	Counterparty       string     `json:"counterparty" firestore:"counterparty"`
	TotalAmount        int64      `json:"totalAmount" firestore:"totalAmount"`
	RemainingAmount    int64      `json:"remainingAmount" firestore:"remainingAmount"`
	MonthlyInstallment int64      `json:"monthlyInstallment" firestore:"monthlyInstallment"`
	DueDay             int        `json:"dueDay" firestore:"dueDay"`
	PaidMonth          string     `json:"paidMonth,omitempty" firestore:"paidMonth"`
	InterestBps        int64      `json:"interestBps" firestore:"interestBps"` // basis points, e.g. 650 = 6.50%
	DeletedAt          *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt          time.Time  `json:"createdAt" firestore:"createdAt"`
}

type Goal struct {
	ID            string     `json:"id" firestore:"id"`
	Name          string     `json:"name" firestore:"name"`
	Kind          string     `json:"kind" firestore:"kind"` // tabungan | pendidikan | darurat | liburan
	TargetAmount  int64      `json:"targetAmount" firestore:"targetAmount"`
	CurrentAmount int64      `json:"currentAmount" firestore:"currentAmount"`
	MonthlyTarget int64      `json:"monthlyTarget" firestore:"monthlyTarget"`
	TargetDate    string     `json:"targetDate" firestore:"targetDate"`
	DeletedAt     *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt     time.Time  `json:"createdAt" firestore:"createdAt"`
	// Computed fields
	ProgressPct       int64  `json:"progressPct" firestore:"-"`
	EstimatedMonths   int64  `json:"estimatedMonths" firestore:"-"`
	EstimatedDoneDate string `json:"estimatedDoneDate,omitempty" firestore:"-"`
}

type Asset struct {
	ID          string     `json:"id" firestore:"id"`
	Name        string     `json:"name" firestore:"name"`
	Kind        string     `json:"kind" firestore:"kind"` // properti | emas | reksadana | saham | deposito | kendaraan | lainnya
	ValueAmount int64      `json:"valueAmount" firestore:"valueAmount"`
	CostBasis   int64      `json:"costBasis" firestore:"costBasis"`
	IsLiquid    bool       `json:"isLiquid" firestore:"isLiquid"`
	Note        string     `json:"note,omitempty" firestore:"note"`
	DeletedAt   *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	UpdatedAt   time.Time  `json:"updatedAt" firestore:"updatedAt"`
}

type Event struct {
	ID           string     `json:"id" firestore:"id"`
	Title        string     `json:"title" firestore:"title"`
	Description  string     `json:"description" firestore:"description"`
	StartAt      string     `json:"startAt" firestore:"startAt"` // ISO or YYYY-MM-DDTHH:MM
	EndAt        string     `json:"endAt" firestore:"endAt"`
	Location     string     `json:"location" firestore:"location"`
	BudgetAmount int64      `json:"budgetAmount" firestore:"budgetAmount"`
	SpentAmount  int64      `json:"spentAmount" firestore:"spentAmount"`
	CreatedBy    string     `json:"createdBy" firestore:"createdBy"`
	DeletedAt    *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt    time.Time  `json:"createdAt" firestore:"createdAt"`
}

type Task struct {
	ID           string     `json:"id" firestore:"id"`
	Title        string     `json:"title" firestore:"title"`
	DueDate      string     `json:"dueDate" firestore:"dueDate"`
	AssigneeUID  string     `json:"assigneeUid" firestore:"assigneeUid"`
	AssigneeName string     `json:"assigneeName" firestore:"assigneeName"`
	Completed    bool       `json:"completed" firestore:"completed"`
	Priority     string     `json:"priority" firestore:"priority"` // rendah | sedang | tinggi
	DeletedAt    *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt    time.Time  `json:"createdAt" firestore:"createdAt"`
}

type ShoppingItem struct {
	ID             string     `json:"id" firestore:"id"`
	Name           string     `json:"name" firestore:"name"`
	Quantity       string     `json:"quantity" firestore:"quantity"`
	EstimatedPrice int64      `json:"estimatedPrice" firestore:"estimatedPrice"`
	Category       string     `json:"category" firestore:"category"`
	Checked        bool       `json:"checked" firestore:"checked"`
	DeletedAt      *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt      time.Time  `json:"createdAt" firestore:"createdAt"`
}

type LinkItem struct {
	ID        string     `json:"id" firestore:"id"`
	Title     string     `json:"title" firestore:"title"`
	URL       string     `json:"url" firestore:"url"`
	Category  string     `json:"category" firestore:"category"`
	Note      string     `json:"note" firestore:"note"`
	DeletedAt *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt time.Time  `json:"createdAt" firestore:"createdAt"`
}

type Vehicle struct {
	ID              string     `json:"id" firestore:"id"`
	Name            string     `json:"name" firestore:"name"`
	PlateNumber     string     `json:"plateNumber" firestore:"plateNumber"`
	Kind            string     `json:"kind" firestore:"kind"` // mobil | motor
	OdometerKm      int64      `json:"odometerKm" firestore:"odometerKm"`
	NextServiceKm   int64      `json:"nextServiceKm" firestore:"nextServiceKm"`
	NextServiceDate string     `json:"nextServiceDate" firestore:"nextServiceDate"`
	TaxDueDate      string     `json:"taxDueDate" firestore:"taxDueDate"`
	STNKDueDate     string     `json:"stnkDueDate" firestore:"stnkDueDate"`
	DeletedAt       *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt       time.Time  `json:"createdAt" firestore:"createdAt"`
}

type ServiceLog struct {
	ID          string     `json:"id" firestore:"id"`
	VehicleID   string     `json:"vehicleId" firestore:"vehicleId"`
	VehicleName string     `json:"vehicleName" firestore:"vehicleName"`
	ServiceDate string     `json:"serviceDate" firestore:"serviceDate"`
	OdometerKm  int64      `json:"odometerKm" firestore:"odometerKm"`
	Description string     `json:"description" firestore:"description"`
	CostAmount  int64      `json:"costAmount" firestore:"costAmount"`
	Workshop    string     `json:"workshop" firestore:"workshop"`
	DeletedAt   *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt   time.Time  `json:"createdAt" firestore:"createdAt"`
}

type HomeAsset struct {
	ID                  string     `json:"id" firestore:"id"`
	Name                string     `json:"name" firestore:"name"`
	Category            string     `json:"category" firestore:"category"` // rumah | elektronik | perabot
	PurchaseDate        string     `json:"purchaseDate" firestore:"purchaseDate"`
	WarrantyUntil       string     `json:"warrantyUntil" firestore:"warrantyUntil"`
	LastMaintenanceDate string     `json:"lastMaintenanceDate" firestore:"lastMaintenanceDate"`
	NextMaintenanceDate string     `json:"nextMaintenanceDate" firestore:"nextMaintenanceDate"`
	EstimatedCost       int64      `json:"estimatedCost" firestore:"estimatedCost"`
	Note                string     `json:"note" firestore:"note"`
	DeletedAt           *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt           time.Time  `json:"createdAt" firestore:"createdAt"`
}

type Journal struct {
	ID               string     `json:"id" firestore:"id"`
	Title            string     `json:"title" firestore:"title"`
	Content          string     `json:"content" firestore:"content"`
	Mood             string     `json:"mood" firestore:"mood"`
	ReflectionPrompt string     `json:"reflectionPrompt,omitempty" firestore:"reflectionPrompt"`
	Date             string     `json:"date" firestore:"date"`
	AuthorUID        string     `json:"authorUid" firestore:"authorUid"`
	AuthorName       string     `json:"authorName" firestore:"authorName"`
	DeletedAt        *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt        time.Time  `json:"createdAt" firestore:"createdAt"`
}

type TimelineItem struct {
	ID            string     `json:"id" firestore:"id"`
	Title         string     `json:"title" firestore:"title"`
	Date          string     `json:"date" firestore:"date"`
	Story         string     `json:"story" firestore:"story"`
	MilestoneType string     `json:"milestoneType" firestore:"milestoneType"`
	CreatedBy     string     `json:"createdBy" firestore:"createdBy"`
	DeletedAt     *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt     time.Time  `json:"createdAt" firestore:"createdAt"`
}

type Approval struct {
	ID              string     `json:"id" firestore:"id"`
	Title           string     `json:"title" firestore:"title"`
	Description     string     `json:"description" firestore:"description"`
	Amount          int64      `json:"amount" firestore:"amount"`
	Category        string     `json:"category" firestore:"category"`
	RequestedBy     string     `json:"requestedBy" firestore:"requestedBy"`
	RequestedByName string     `json:"requestedByName" firestore:"requestedByName"`
	Status          string     `json:"status" firestore:"status"` // pending | approved | rejected
	DecidedBy       string     `json:"decidedBy,omitempty" firestore:"decidedBy"`
	DecidedByName   string     `json:"decidedByName,omitempty" firestore:"decidedByName"`
	DecidedAt       *time.Time `json:"decidedAt,omitempty" firestore:"decidedAt"`
	DeletedAt       *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt       time.Time  `json:"createdAt" firestore:"createdAt"`
}

type SplitExpense struct {
	ID           string     `json:"id" firestore:"id"`
	Title        string     `json:"title" firestore:"title"`
	TotalAmount  int64      `json:"totalAmount" firestore:"totalAmount"`
	PaidByUID    string     `json:"paidByUid" firestore:"paidByUid"`
	PaidByName   string     `json:"paidByName" firestore:"paidByName"`
	HusbandShare int64      `json:"husbandShare" firestore:"husbandShare"`
	WifeShare    int64      `json:"wifeShare" firestore:"wifeShare"`
	Settled      bool       `json:"settled" firestore:"settled"`
	Date         string     `json:"date" firestore:"date"`
	DeletedAt    *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
	CreatedAt    time.Time  `json:"createdAt" firestore:"createdAt"`
}

type ConversationCard struct {
	ID       string `json:"id"`
	Category string `json:"category"` // Keuangan | Impian | Apresiasi | Refleksi | Seru
	Question string `json:"question"`
	Tip      string `json:"tip"`
}

// PrivateItem is stored strictly under users/{uid}/private/{id} with AES-256 encrypted payload.
type PrivateItem struct {
	ID               string     `json:"id" firestore:"id"`
	UID              string     `json:"uid" firestore:"uid"`
	Kind             string     `json:"kind" firestore:"kind"` // note | wallet | transaction
	Title            string     `json:"title" firestore:"title"`
	EncryptedPayload string     `json:"-" firestore:"encryptedPayload"`
	Content          string     `json:"content" firestore:"-"` // decrypted in memory only for owner
	Amount           int64      `json:"amount" firestore:"amount"`
	CreatedAt        time.Time  `json:"createdAt" firestore:"createdAt"`
	UpdatedAt        time.Time  `json:"updatedAt" firestore:"updatedAt"`
	DeletedAt        *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

type TrashEntry struct {
	Collection string    `json:"collection"`
	ID         string    `json:"id"`
	Label      string    `json:"label"`
	Amount     int64     `json:"amount,omitempty"`
	DeletedAt  time.Time `json:"deletedAt"`
}

type SearchResult struct {
	Kind     string `json:"kind"`
	ID       string `json:"id"`
	Title    string `json:"title"`
	Subtitle string `json:"subtitle"`
	Amount   int64  `json:"amount,omitempty"`
	Route    string `json:"route"`
}

type SyncEvent struct {
	FamilyID   string    `json:"familyId"`
	Collection string    `json:"collection"`
	Action     string    `json:"action"` // create | update | delete | restore
	ActorUID   string    `json:"actorUid"`
	ActorName  string    `json:"actorName"`
	Summary    string    `json:"summary"`
	Timestamp  time.Time `json:"timestamp"`
}
