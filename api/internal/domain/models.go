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
	AvatarURL         string          `json:"avatarUrl,omitempty" firestore:"avatarUrl"`
	FamilyID          string          `json:"familyId" firestore:"familyId"`
	PasswordHash      string          `json:"-" firestore:"passwordHash"`
	HasPassword       bool            `json:"hasPassword" firestore:"-"`
	PINHash           string          `json:"-" firestore:"pinHash"`
	HasPIN            bool            `json:"hasPin" firestore:"-"`
	PINFailedAttempts int             `json:"-" firestore:"pinFailedAttempts"`
	PINLockedUntil    *time.Time      `json:"-" firestore:"pinLockedUntil"`
	FCMTokens         []string        `json:"fcmTokens,omitempty" firestore:"fcmTokens"`
	Preferences       UserPreferences `json:"preferences" firestore:"preferences"`
	CreatedAt         time.Time       `json:"createdAt" firestore:"createdAt"`
}

// HomeCardConfig stores customizable photo and visible widgets for the Beranda hero card.
type HomeCardConfig struct {
	CoverImage string   `json:"coverImage,omitempty" firestore:"coverImage"`
	Greeting   string   `json:"greeting,omitempty" firestore:"greeting"`
	City       string   `json:"city,omitempty" firestore:"city"`
	Lat        float64  `json:"lat,omitempty" firestore:"lat"`
	Lon        float64  `json:"lon,omitempty" firestore:"lon"`
	Widgets    []string `json:"widgets,omitempty" firestore:"widgets"`
}

// RecapImportLog records previously confirmed WhatsApp recap imports for duplicate detection.
type RecapImportLog struct {
	Hash        string    `json:"hash" firestore:"hash"`
	ImportedAt  time.Time `json:"importedAt" firestore:"importedAt"`
	ItemCount   int       `json:"itemCount" firestore:"itemCount"`
	TotalAmount int64     `json:"totalAmount" firestore:"totalAmount"`
}

// Family represents a shared family workspace stored at families/{familyId}.
type Family struct {
	ID                   string            `json:"id" firestore:"id"`
	Name                 string            `json:"name" firestore:"name"`
	Timezone             string            `json:"timezone" firestore:"timezone"` // default Asia/Jakarta
	Currency             string            `json:"currency" firestore:"currency"` // default IDR
	AllocationNeedsPct   int64             `json:"allocationNeedsPct" firestore:"allocationNeedsPct"`
	AllocationWantsPct   int64             `json:"allocationWantsPct" firestore:"allocationWantsPct"`
	AllocationSavingsPct int64             `json:"allocationSavingsPct" firestore:"allocationSavingsPct"`
	HomeCard             *HomeCardConfig   `json:"homeCard,omitempty" firestore:"homeCard"`
	Khatam               *KhatamTarget     `json:"khatam,omitempty" firestore:"khatam,omitempty"`
	CategoryRules        map[string]string `json:"categoryRules,omitempty" firestore:"categoryRules"`
	RecapImports         []RecapImportLog  `json:"recapImports,omitempty" firestore:"recapImports"`
	CreatedBy            string            `json:"createdBy" firestore:"createdBy"`
	CreatedAt            time.Time         `json:"createdAt" firestore:"createdAt"`
}

type Member struct {
	UID         string    `json:"uid" firestore:"uid"`
	DisplayName string    `json:"displayName" firestore:"displayName"`
	Email       string    `json:"email" firestore:"email"`
	Role        string    `json:"role" firestore:"role"`
	AvatarURL   string    `json:"avatarUrl,omitempty" firestore:"avatarUrl"`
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
	Time            string     `json:"time,omitempty" firestore:"time,omitempty"` // HH:MM
	ReimburseStatus string     `json:"reimburseStatus,omitempty" firestore:"reimburseStatus,omitempty"` // "" | "pending" | "reimbursed"
	ReimbursedAt    *time.Time `json:"reimbursedAt,omitempty" firestore:"reimbursedAt,omitempty"`
	CreatedBy       string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName   string     `json:"createdByName" firestore:"createdByName"`
	ReceiptRef      string     `json:"receiptRef,omitempty" firestore:"receiptRef"`
	RawText         string     `json:"rawText,omitempty" firestore:"rawText"`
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

// --- Modul Si Kecil (Tahap 1: Profil Anak & Mode Kehamilan) ---

type ChecklistItem struct {
	ID       string `json:"id" firestore:"id"`
	Category string `json:"category" firestore:"category"` // tas_ibu | tas_bayi | dokumen | perlengkapan
	Title    string `json:"title" firestore:"title"`
	Checked  bool   `json:"checked" firestore:"checked"`
	Note     string `json:"note,omitempty" firestore:"note"`
}

type BabyNameIdea struct {
	ID            string         `json:"id" firestore:"id"`
	Name          string         `json:"name" firestore:"name"`
	Gender        string         `json:"gender" firestore:"gender"` // L | P | unisex
	Meaning       string         `json:"meaning,omitempty" firestore:"meaning"`
	Note          string         `json:"note,omitempty" firestore:"note"`
	CreatedBy     string         `json:"createdBy" firestore:"createdBy"`
	CreatedByName string         `json:"createdByName" firestore:"createdByName"`
	Ratings       map[string]int `json:"ratings,omitempty" firestore:"ratings"` // uid -> 1..5
	Chosen        bool           `json:"chosen" firestore:"chosen"`
	CreatedAt     time.Time      `json:"createdAt" firestore:"createdAt"`
}

type PregnancyData struct {
	HPHT           string          `json:"hpht,omitempty" firestore:"hpht"`
	HPL            string          `json:"hpl,omitempty" firestore:"hpl"`
	Checklist      []ChecklistItem `json:"checklist,omitempty" firestore:"checklist"`
	NameIdeas      []BabyNameIdea  `json:"nameIdeas,omitempty" firestore:"nameIdeas"`
	DeliveryGoalID string          `json:"deliveryGoalId,omitempty" firestore:"deliveryGoalId"`
	Notes          string          `json:"notes,omitempty" firestore:"notes"`
}

type Child struct {
	ID               string         `json:"id" firestore:"id"`
	Name             string         `json:"name" firestore:"name"`
	Nickname         string         `json:"nickname,omitempty" firestore:"nickname"`
	Mode             string         `json:"mode" firestore:"mode"`     // pregnancy | baby
	Gender           string         `json:"gender" firestore:"gender"` // L | P | unknown
	BirthDate        string         `json:"birthDate,omitempty" firestore:"birthDate"`
	BirthWeightGrams int64          `json:"birthWeightGrams,omitempty" firestore:"birthWeightGrams"`
	BirthLengthCm    float64        `json:"birthLengthCm,omitempty" firestore:"birthLengthCm"`
	BirthNotes       string         `json:"birthNotes,omitempty" firestore:"birthNotes"`
	AvatarImage       string                  `json:"avatarImage,omitempty" firestore:"avatarImage"`
	Pregnancy         *PregnancyData          `json:"pregnancy,omitempty" firestore:"pregnancy"`
	EmergencyContacts []ChildEmergencyContact `json:"emergencyContacts,omitempty" firestore:"emergencyContacts"`
	Supplies          []ChildSupplyItem       `json:"supplies,omitempty" firestore:"supplies"`
	ActiveTimers      []ChildActiveTimer      `json:"activeTimers,omitempty" firestore:"activeTimers"`
	CreatedBy         string                  `json:"createdBy" firestore:"createdBy"`
	CreatedAt        time.Time      `json:"createdAt" firestore:"createdAt"`
	UpdatedAt        time.Time      `json:"updatedAt" firestore:"updatedAt"`
	DeletedAt        *time.Time     `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

type PregnancyVisit struct {
	ID              string     `json:"id" firestore:"id"`
	ChildID         string     `json:"childId" firestore:"childId"`
	VisitDate       string     `json:"visitDate" firestore:"visitDate"`
	NextVisitDate   string     `json:"nextVisitDate,omitempty" firestore:"nextVisitDate"`
	ProviderName    string     `json:"providerName,omitempty" firestore:"providerName"`
	Clinic          string     `json:"clinic,omitempty" firestore:"clinic"`
	GestationalWeek int        `json:"gestationalWeek,omitempty" firestore:"gestationalWeek"`
	WeightKg        float64    `json:"weightKg,omitempty" firestore:"weightKg"`
	BloodPressure   string     `json:"bloodPressure,omitempty" firestore:"bloodPressure"`
	Notes           string     `json:"notes,omitempty" firestore:"notes"`
	USGImage        string     `json:"usgImage,omitempty" firestore:"usgImage"` // private compressed data URL (no public link)
	CreatedBy       string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName   string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt       time.Time  `json:"createdAt" firestore:"createdAt"`
	DeletedAt       *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

// --- Modul Si Kecil (Tahap 2: Catat Harian & Stok ASIP FIFO) ---

type ChildActivity struct {
	ID            string     `json:"id" firestore:"id"`
	ChildID       string     `json:"childId" firestore:"childId"`
	ClientEventID string     `json:"clientEventId,omitempty" firestore:"clientEventId"` // for idempotent offline sync
	Kind          string     `json:"kind" firestore:"kind"`                             // breastfeed | asip | formula | sleep | diaper | temperature | medicine
	StartedAt     string     `json:"startedAt" firestore:"startedAt"`                   // RFC3339
	EndedAt       string     `json:"endedAt,omitempty" firestore:"endedAt"`
	DurationSec   int        `json:"durationSec,omitempty" firestore:"durationSec"`
	Side          string     `json:"side,omitempty" firestore:"side"`             // left | right | both
	AmountMl      int        `json:"amountMl,omitempty" firestore:"amountMl"`
	DiaperType    string     `json:"diaperType,omitempty" firestore:"diaperType"` // wet | dirty | both
	TempC         float64    `json:"tempC,omitempty" firestore:"tempC"`
	MedicineName  string     `json:"medicineName,omitempty" firestore:"medicineName"`
	Notes         string     `json:"notes,omitempty" firestore:"notes"`
	MilkBatchID   string     `json:"milkBatchId,omitempty" firestore:"milkBatchId"`
	CreatedBy     string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt     time.Time  `json:"createdAt" firestore:"createdAt"`
	DeletedAt     *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

type MilkStockBatch struct {
	ID            string     `json:"id" firestore:"id"`
	ChildID       string     `json:"childId" firestore:"childId"`
	PumpedAt      string     `json:"pumpedAt" firestore:"pumpedAt"` // RFC3339 or YYYY-MM-DDTHH:MM
	VolumeMl      int        `json:"volumeMl" firestore:"volumeMl"`
	RemainingMl   int        `json:"remainingMl" firestore:"remainingMl"`
	Storage       string     `json:"storage" firestore:"storage"` // chiller | freezer_pintu | freezer_dalam | suhu_ruang
	Label         string     `json:"label,omitempty" firestore:"label"`
	Notes         string     `json:"notes,omitempty" firestore:"notes"`
	Status        string     `json:"status" firestore:"status"` // available | used
	CreatedBy     string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt     time.Time  `json:"createdAt" firestore:"createdAt"`
	UpdatedAt     time.Time  `json:"updatedAt" firestore:"updatedAt"`
	DeletedAt     *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

// --- Modul Si Kecil (Tahap 3: Tumbuh Kembang WHO & Imunisasi IDAI/Kemenkes) ---

type GrowthRecord struct {
	ID                  string     `json:"id" firestore:"id"`
	ChildID             string     `json:"childId" firestore:"childId"`
	MeasuredAt          string     `json:"measuredAt" firestore:"measuredAt"` // YYYY-MM-DD
	AgeMonths           float64    `json:"ageMonths" firestore:"ageMonths"`
	WeightKg            float64    `json:"weightKg,omitempty" firestore:"weightKg"`
	HeightCm            float64    `json:"heightCm,omitempty" firestore:"heightCm"`
	HeadCircumferenceCm float64    `json:"headCircumferenceCm,omitempty" firestore:"headCircumferenceCm"`
	Notes               string     `json:"notes,omitempty" firestore:"notes"`
	CreatedBy           string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName       string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt           time.Time  `json:"createdAt" firestore:"createdAt"`
	DeletedAt           *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

type ImmunizationRecord struct {
	ID                   string     `json:"id" firestore:"id"`
	ChildID              string     `json:"childId" firestore:"childId"`
	VaccineCode          string     `json:"vaccineCode,omitempty" firestore:"vaccineCode"`
	VaccineName          string     `json:"vaccineName" firestore:"vaccineName"`
	DoseLabel            string     `json:"doseLabel,omitempty" firestore:"doseLabel"`
	RecommendedAgeMonths int        `json:"recommendedAgeMonths" firestore:"recommendedAgeMonths"`
	Category             string     `json:"category,omitempty" firestore:"category"` // wajib_kemenkes | rekomendasi_idai | khusus | custom
	DueDate              string     `json:"dueDate,omitempty" firestore:"dueDate"`   // YYYY-MM-DD
	Status               string     `json:"status" firestore:"status"`               // pending | done | skipped
	GivenDate            string     `json:"givenDate,omitempty" firestore:"givenDate"`
	Provider             string     `json:"provider,omitempty" firestore:"provider"`
	BatchNumber          string     `json:"batchNumber,omitempty" firestore:"batchNumber"`
	Notes                string     `json:"notes,omitempty" firestore:"notes"`
	ProofImage           string     `json:"proofImage,omitempty" firestore:"proofImage"` // private compressed data URL (no public link)
	CreatedBy            string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName        string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt            time.Time  `json:"createdAt" firestore:"createdAt"`
	UpdatedAt            time.Time  `json:"updatedAt" firestore:"updatedAt"`
	DeletedAt            *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

// --- Modul Si Kecil (Tahap 4: MPASI, Milestone, Kesehatan, Dokumen, Stok & Kontak Darurat) ---

type ChildEmergencyContact struct {
	ID      string `json:"id" firestore:"id"`
	Name    string `json:"name" firestore:"name"`
	Role    string `json:"role,omitempty" firestore:"role"` // Dokter Anak | Bidan | RS / IGD | Lainnya
	Phone   string `json:"phone" firestore:"phone"`
	Address string `json:"address,omitempty" firestore:"address"`
	Notes   string `json:"notes,omitempty" firestore:"notes"`
}

type ChildSupplyItem struct {
	ID           string    `json:"id" firestore:"id"`
	Name         string    `json:"name" firestore:"name"`
	Category     string    `json:"category" firestore:"category"` // popok | susu | perlengkapan
	Quantity     int       `json:"quantity" firestore:"quantity"`
	Unit         string    `json:"unit" firestore:"unit"` // pack | kaleng | pcs | botol
	LowThreshold int       `json:"lowThreshold" firestore:"lowThreshold"`
	Notes        string    `json:"notes,omitempty" firestore:"notes"`
	UpdatedAt    time.Time `json:"updatedAt" firestore:"updatedAt"`
}

type ChildMeal struct {
	ID               string     `json:"id" firestore:"id"`
	ChildID          string     `json:"childId" firestore:"childId"`
	Date             string     `json:"date" firestore:"date"`         // YYYY-MM-DD
	MealSlot         string     `json:"mealSlot" firestore:"mealSlot"` // pagi | siang | sore | selingan | resep
	Title            string     `json:"title" firestore:"title"`
	Ingredients      string     `json:"ingredients,omitempty" firestore:"ingredients"`
	RecipeSteps      string     `json:"recipeSteps,omitempty" firestore:"recipeSteps"`
	Texture          string     `json:"texture,omitempty" firestore:"texture"`
	IsNewFood        bool       `json:"isNewFood" firestore:"isNewFood"`
	NewFoodName      string     `json:"newFoodName,omitempty" firestore:"newFoodName"`
	AllergyReaction  string     `json:"allergyReaction,omitempty" firestore:"allergyReaction"` // none | mild | moderate | severe
	AllergyNotes     string     `json:"allergyNotes,omitempty" firestore:"allergyNotes"`
	IsRecipeTemplate bool       `json:"isRecipeTemplate" firestore:"isRecipeTemplate"`
	Notes            string     `json:"notes,omitempty" firestore:"notes"`
	CreatedBy        string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName    string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt        time.Time  `json:"createdAt" firestore:"createdAt"`
	DeletedAt        *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

type ChildMilestone struct {
	ID             string     `json:"id" firestore:"id"`
	ChildID        string     `json:"childId" firestore:"childId"`
	Title          string     `json:"title" firestore:"title"`
	Date           string     `json:"date" firestore:"date"`         // YYYY-MM-DD
	Category       string     `json:"category" firestore:"category"` // motorik | bahasa | sosial | momen
	Story          string     `json:"story,omitempty" firestore:"story"`
	PhotoImage     string     `json:"photoImage,omitempty" firestore:"photoImage"` // private compressed data URL
	TimelineItemID string     `json:"timelineItemId,omitempty" firestore:"timelineItemId"`
	CreatedBy      string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName  string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt      time.Time  `json:"createdAt" firestore:"createdAt"`
	DeletedAt      *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

type ChildHealthRecord struct {
	ID            string     `json:"id" firestore:"id"`
	ChildID       string     `json:"childId" firestore:"childId"`
	Kind          string     `json:"kind" firestore:"kind"` // sakit | kunjungan_dokter | alergi | catatan
	Date          string     `json:"date" firestore:"date"` // YYYY-MM-DD
	Title         string     `json:"title" firestore:"title"`
	Symptoms      string     `json:"symptoms,omitempty" firestore:"symptoms"`
	ProviderName  string     `json:"providerName,omitempty" firestore:"providerName"`
	Clinic        string     `json:"clinic,omitempty" firestore:"clinic"`
	Notes         string     `json:"notes,omitempty" firestore:"notes"`
	FollowUpDate  string     `json:"followUpDate,omitempty" firestore:"followUpDate"`
	CreatedBy     string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt     time.Time  `json:"createdAt" firestore:"createdAt"`
	DeletedAt     *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

type ChildDocument struct {
	ID            string     `json:"id" firestore:"id"`
	ChildID       string     `json:"childId" firestore:"childId"`
	DocType       string     `json:"docType" firestore:"docType"` // akta | kk | bpjs | kia | lainnya
	Title         string     `json:"title" firestore:"title"`
	DocNumber     string     `json:"docNumber,omitempty" firestore:"docNumber"`
	IssuedDate    string     `json:"issuedDate,omitempty" firestore:"issuedDate"`
	Notes         string     `json:"notes,omitempty" firestore:"notes"`
	FileImage     string     `json:"fileImage,omitempty" firestore:"fileImage"` // private compressed data URL (no public link)
	CreatedBy     string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt     time.Time  `json:"createdAt" firestore:"createdAt"`
	UpdatedAt     time.Time  `json:"updatedAt" firestore:"updatedAt"`
	DeletedAt     *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

// --- Modul Si Kecil (Tahap 3: Notifikasi, Pengingat & Timer Aktif) ---

type ChildActiveTimer struct {
	Kind          string `json:"kind" firestore:"kind"` // breastfeed | sleep
	Side          string `json:"side,omitempty" firestore:"side"`
	StartedAt     string `json:"startedAt" firestore:"startedAt"` // RFC3339
	StartedBy     string `json:"startedBy" firestore:"startedBy"`
	StartedByName string `json:"startedByName" firestore:"startedByName"`
}

type ChildReminder struct {
	ID                  string     `json:"id" firestore:"id"`
	FamilyID            string     `json:"familyId" firestore:"familyId"`
	ChildID             string     `json:"childId" firestore:"childId"`
	Kind                string     `json:"kind" firestore:"kind"` // breastfeed | pumping | diaper | medicine | custom | immunization | checkup | growth
	Title               string     `json:"title" firestore:"title"`
	Notes               string     `json:"notes,omitempty" firestore:"notes"`
	ScheduleMode        string     `json:"scheduleMode" firestore:"scheduleMode"` // interval | fixed_times | one_time
	IntervalMinutes     int        `json:"intervalMinutes,omitempty" firestore:"intervalMinutes"`
	FixedTimes          []string   `json:"fixedTimes,omitempty" firestore:"fixedTimes"` // ["08:00","20:00"]
	NextTriggerAt       string     `json:"nextTriggerAt,omitempty" firestore:"nextTriggerAt"` // RFC3339
	SnoozedUntil        string     `json:"snoozedUntil,omitempty" firestore:"snoozedUntil"`   // RFC3339
	RecipientScope      string     `json:"recipientScope" firestore:"recipientScope"`         // self | partner | both
	OwnerUID            string     `json:"ownerUid,omitempty" firestore:"ownerUid"`
	Important           bool       `json:"important" firestore:"important"`
	Enabled             bool       `json:"enabled" firestore:"enabled"`
	AutoReschedule      bool       `json:"autoReschedule" firestore:"autoReschedule"`
	ScheduleVersion     int64      `json:"scheduleVersion" firestore:"scheduleVersion"`
	LastCompletedAt     string     `json:"lastCompletedAt,omitempty" firestore:"lastCompletedAt"`
	LastCompletedBy     string     `json:"lastCompletedBy,omitempty" firestore:"lastCompletedBy"`
	LastCompletedByName string     `json:"lastCompletedByName,omitempty" firestore:"lastCompletedByName"`
	LastDispatchedKey   string     `json:"lastDispatchedKey,omitempty" firestore:"lastDispatchedKey"`
	CloudTaskName       string     `json:"cloudTaskName,omitempty" firestore:"cloudTaskName"`
	CreatedBy           string     `json:"createdBy" firestore:"createdBy"`
	CreatedByName       string     `json:"createdByName" firestore:"createdByName"`
	CreatedAt           time.Time  `json:"createdAt" firestore:"createdAt"`
	UpdatedAt           time.Time  `json:"updatedAt" firestore:"updatedAt"`
	DeletedAt           *time.Time `json:"deletedAt,omitempty" firestore:"deletedAt"`
}

type PrayerSettingItem struct {
	Mode       string `json:"mode" firestore:"mode"`             // adzan | notify | off
	BeforeMins int    `json:"beforeMins" firestore:"beforeMins"` // 0..60
}

type PrayerPreferences struct {
	LocationMode      string                       `json:"locationMode" firestore:"locationMode"` // gps | city
	CityID            string                       `json:"cityId,omitempty" firestore:"cityId"`
	CityName          string                       `json:"cityName" firestore:"cityName"`
	Latitude          float64                      `json:"latitude" firestore:"latitude"`
	Longitude         float64                      `json:"longitude" firestore:"longitude"`
	Timezone          string                       `json:"timezone" firestore:"timezone"`
	PushEnabled       bool                         `json:"pushEnabled" firestore:"pushEnabled"`
	NativeLocalActive bool                         `json:"nativeLocalActive" firestore:"nativeLocalActive"`
	Prayers           map[string]PrayerSettingItem `json:"prayers" firestore:"prayers"`
	UpdatedAt         time.Time                    `json:"updatedAt" firestore:"updatedAt"`
}

type KemenagCity struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Province  string  `json:"province,omitempty"`
	Latitude  float64 `json:"latitude,omitempty"`
	Longitude float64 `json:"longitude,omitempty"`
	Timezone  string  `json:"timezone"`
}

type PrayerDaySchedule struct {
	Date      string `json:"date"` // YYYY-MM-DD
	Imsak     string `json:"imsak"`
	Subuh     string `json:"subuh"`
	Terbit    string `json:"terbit"`
	Dhuha     string `json:"dhuha"`
	Dzuhur    string `json:"dzuhur"`
	Ashar     string `json:"ashar"`
	Maghrib   string `json:"maghrib"`
	Isya      string `json:"isya"`
	HijriDate string `json:"hijriDate,omitempty"`
}

type PrayerScheduleResponse struct {
	Source    string              `json:"source"`
	Method    string              `json:"method"`
	CityID    string              `json:"cityId,omitempty"`
	CityName  string              `json:"cityName"`
	Latitude  float64             `json:"latitude"`
	Longitude float64             `json:"longitude"`
	Timezone  string              `json:"timezone"`
	FetchedAt string              `json:"fetchedAt"`
	CacheDays int                 `json:"cacheDays"`
	Days      []PrayerDaySchedule `json:"days"`
}

type NotificationPreferences struct {
	Enabled            bool               `json:"enabled" firestore:"enabled"`
	Categories         map[string]bool    `json:"categories" firestore:"categories"`
	QuietHoursEnabled  bool               `json:"quietHoursEnabled" firestore:"quietHoursEnabled"`
	QuietStart         string             `json:"quietStart" firestore:"quietStart"` // HH:MM
	QuietEnd           string             `json:"quietEnd" firestore:"quietEnd"`     // HH:MM
	Timezone           string             `json:"timezone" firestore:"timezone"`
	LockScreenSafeText bool               `json:"lockScreenSafeText" firestore:"lockScreenSafeText"`
	CoalesceWindowSec  int                `json:"coalesceWindowSec" firestore:"coalesceWindowSec"`
	CaptureToken       string             `json:"-" firestore:"captureToken"`
	Prayer             *PrayerPreferences  `json:"prayer,omitempty" firestore:"prayer,omitempty"`
	Quran              *QuranUserState     `json:"quran,omitempty" firestore:"quran,omitempty"`
	IbadahTracker      *IbadahTrackerState `json:"ibadahTracker,omitempty" firestore:"ibadahTracker,omitempty"`
	UpdatedAt          time.Time           `json:"updatedAt" firestore:"updatedAt"`
}

// --- Modul Ibadah (Tahap 3: Doa Harian, Mode Ramadan & Checklist Privat) ---

type DoaItem struct {
	ID      int      `json:"id"`
	Grup    string   `json:"grup"`
	Nama    string   `json:"nama"`
	Ar      string   `json:"ar"`
	Tr      string   `json:"tr"`
	Idn     string   `json:"idn"`
	Tentang string   `json:"tentang"`
	Tag     []string `json:"tag,omitempty"`
}

type DoaListResponse struct {
	Source      string    `json:"source"`
	SourceURL   string    `json:"sourceUrl"`
	RetrievedAt string    `json:"retrievedAt"`
	Total       int       `json:"total"`
	Items       []DoaItem `json:"items"`
}

type IbadahDailyChecklist struct {
	Date        string          `json:"date" firestore:"date"`
	Items       map[string]bool `json:"items" firestore:"items"`
	FastingType string          `json:"fastingType,omitempty" firestore:"fastingType,omitempty"`
	Notes       string          `json:"notes,omitempty" firestore:"notes,omitempty"`
	UpdatedAt   string          `json:"updatedAt" firestore:"updatedAt"`
}

type IbadahTrackerState struct {
	PrivateByDefault     bool                            `json:"privateByDefault" firestore:"privateByDefault"`
	RamadanMode          string                          `json:"ramadanMode" firestore:"ramadanMode"` // auto | on | off
	FavoriteDoaIDs       []int                           `json:"favoriteDoaIds" firestore:"favoriteDoaIds"`
	CustomChecklistItems []string                        `json:"customChecklistItems" firestore:"customChecklistItems"`
	DailyLogs            map[string]IbadahDailyChecklist `json:"dailyLogs" firestore:"dailyLogs"`
	UpdatedAt            time.Time                       `json:"updatedAt" firestore:"updatedAt"`
}

// --- Modul Ibadah (Tahap 2: Al-Qur'an & Target Khatam Bersama) ---

type QuranSurahSummary struct {
	Nomor       int               `json:"nomor"`
	Nama        string            `json:"nama"`
	NamaLatin   string            `json:"namaLatin"`
	JumlahAyat  int               `json:"jumlahAyat"`
	TempatTurun string            `json:"tempatTurun"`
	Arti        string            `json:"arti"`
	Deskripsi   string            `json:"deskripsi"`
	AudioFull   map[string]string `json:"audioFull,omitempty"`
}

type QuranAyat struct {
	NomorAyat     int               `json:"nomorAyat"`
	TeksArab      string            `json:"teksArab"`
	TeksLatin     string            `json:"teksLatin"`
	TeksIndonesia string            `json:"teksIndonesia"`
	Audio         map[string]string `json:"audio,omitempty"`
}

type QuranSurahListResponse struct {
	Source      string              `json:"source"`
	SourceURL   string              `json:"sourceUrl"`
	RetrievedAt string              `json:"retrievedAt"`
	Surahs      []QuranSurahSummary `json:"surahs"`
}

type QuranSurahDetailResponse struct {
	Source      string            `json:"source"`
	SourceURL   string            `json:"sourceUrl"`
	RetrievedAt string            `json:"retrievedAt"`
	Nomor       int               `json:"nomor"`
	Nama        string            `json:"nama"`
	NamaLatin   string            `json:"namaLatin"`
	JumlahAyat  int               `json:"jumlahAyat"`
	TempatTurun string            `json:"tempatTurun"`
	Arti        string            `json:"arti"`
	Deskripsi   string            `json:"deskripsi"`
	AudioFull   map[string]string `json:"audioFull,omitempty"`
	Ayat        []QuranAyat       `json:"ayat"`
}

type QuranBookmark struct {
	Surah     int    `json:"surah" firestore:"surah"`
	SurahName string `json:"surahName" firestore:"surahName"`
	Ayat      int    `json:"ayat" firestore:"ayat"`
	Note      string `json:"note,omitempty" firestore:"note,omitempty"`
	CreatedAt string `json:"createdAt" firestore:"createdAt"`
}

type QuranLastRead struct {
	Surah     int    `json:"surah" firestore:"surah"`
	SurahName string `json:"surahName" firestore:"surahName"`
	Ayat      int    `json:"ayat" firestore:"ayat"`
	Juz       int    `json:"juz,omitempty" firestore:"juz,omitempty"`
	UpdatedAt string `json:"updatedAt" firestore:"updatedAt"`
}

type QuranUserState struct {
	FontSize        int             `json:"fontSize" firestore:"fontSize"`
	ShowLatin       bool            `json:"showLatin" firestore:"showLatin"`
	ShowTranslation bool            `json:"showTranslation" firestore:"showTranslation"`
	ReciterID       string          `json:"reciterId" firestore:"reciterId"`
	AutoNextAudio   bool            `json:"autoNextAudio" firestore:"autoNextAudio"`
	LastRead        *QuranLastRead  `json:"lastRead,omitempty" firestore:"lastRead,omitempty"`
	Bookmarks       []QuranBookmark `json:"bookmarks" firestore:"bookmarks"`
	UpdatedAt       time.Time       `json:"updatedAt" firestore:"updatedAt"`
}

type KhatamJuzCompletion struct {
	Juz             int    `json:"juz" firestore:"juz"`
	Completed       bool   `json:"completed" firestore:"completed"`
	CompletedByUID  string `json:"completedByUid" firestore:"completedByUid"`
	CompletedByName string `json:"completedByName" firestore:"completedByName"`
	CompletedAt     string `json:"completedAt" firestore:"completedAt"`
}

type KhatamTarget struct {
	Active       bool                           `json:"active" firestore:"active"`
	Title        string                         `json:"title" firestore:"title"`
	StartDate    string                         `json:"startDate" firestore:"startDate"`
	TargetDate   string                         `json:"targetDate" firestore:"targetDate"`
	Notes        string                         `json:"notes,omitempty" firestore:"notes,omitempty"`
	TotalJuz     int                            `json:"totalJuz" firestore:"totalJuz"`
	CompletedJuz map[string]KhatamJuzCompletion `json:"completedJuz" firestore:"completedJuz"`
	UpdatedBy    string                         `json:"updatedBy,omitempty" firestore:"updatedBy,omitempty"`
	UpdatedAt    time.Time                      `json:"updatedAt" firestore:"updatedAt"`
}

type DeviceToken struct {
	DeviceID  string    `json:"deviceId" firestore:"deviceId"`
	Token     string    `json:"token" firestore:"token"`
	Endpoint  string    `json:"endpoint,omitempty" firestore:"endpoint"`
	P256dh    string    `json:"p256dh,omitempty" firestore:"p256dh"`
	Auth      string    `json:"auth,omitempty" firestore:"auth"`
	Platform  string    `json:"platform" firestore:"platform"` // web | ios_pwa | android_pwa
	UserAgent string    `json:"userAgent,omitempty" firestore:"userAgent"`
	CreatedAt time.Time `json:"createdAt" firestore:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt" firestore:"updatedAt"`
}

type InAppNotification struct {
	ID             string            `json:"id" firestore:"id"`
	UID            string            `json:"uid" firestore:"uid"`
	FamilyID       string            `json:"familyId,omitempty" firestore:"familyId"`
	ChildID        string            `json:"childId,omitempty" firestore:"childId"`
	ReminderID     string            `json:"reminderId,omitempty" firestore:"reminderId"`
	Category       string            `json:"category" firestore:"category"`
	Title          string            `json:"title" firestore:"title"`
	Body           string            `json:"body" firestore:"body"`
	SafeLockTitle  string            `json:"safeLockTitle" firestore:"safeLockTitle"`
	SafeLockBody   string            `json:"safeLockBody" firestore:"safeLockBody"`
	ActorUID       string            `json:"actorUid,omitempty" firestore:"actorUid"`
	ActorName      string            `json:"actorName,omitempty" firestore:"actorName"`
	Important      bool              `json:"important" firestore:"important"`
	ActionType     string            `json:"actionType,omitempty" firestore:"actionType"` // none | reminder_confirm | add_to_shopping
	ActionPayload  map[string]string `json:"actionPayload,omitempty" firestore:"actionPayload"`
	Status         string            `json:"status" firestore:"status"` // unread | read | done | snoozed | cancelled
	CoalesceKey    string            `json:"coalesceKey,omitempty" firestore:"coalesceKey"`
	EventCount     int               `json:"eventCount" firestore:"eventCount"`
	EventSummaries []string          `json:"eventSummaries,omitempty" firestore:"eventSummaries"`
	DedupeKey      string            `json:"dedupeKey,omitempty" firestore:"dedupeKey"`
	ReadAt         *time.Time        `json:"readAt,omitempty" firestore:"readAt"`
	ActedAt        *time.Time        `json:"actedAt,omitempty" firestore:"actedAt"`
	CreatedAt      time.Time         `json:"createdAt" firestore:"createdAt"`
	UpdatedAt      time.Time         `json:"updatedAt" firestore:"updatedAt"`
}
