package service

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

type FinanceService struct {
	store repository.Store
}

func NewFinanceService(store repository.Store) *FinanceService {
	return &FinanceService{store: store}
}

type AllocationBreakdown struct {
	NeedsPct      int64 `json:"needsPct"`
	WantsPct      int64 `json:"wantsPct"`
	SavingsPct    int64 `json:"savingsPct"`
	NeedsTarget   int64 `json:"needsTarget"`
	WantsTarget   int64 `json:"wantsTarget"`
	SavingsTarget int64 `json:"savingsTarget"`
	NeedsActual   int64 `json:"needsActual"`
	WantsActual   int64 `json:"wantsActual"`
	SavingsActual int64 `json:"savingsActual"`
}

type MonthlySummary struct {
	Month        string `json:"month"`
	TotalIncome  int64  `json:"totalIncome"`
	TotalExpense int64  `json:"totalExpense"`
	NetCashflow  int64  `json:"netCashflow"`
}

type DashboardData struct {
	Month                      string              `json:"month"`
	TotalBalance               int64               `json:"totalBalance"`
	LiquidBalance              int64               `json:"liquidBalance"`
	UnpaidBills                int64               `json:"unpaidBills"`
	UnpaidInstallments         int64               `json:"unpaidInstallments"`
	RemainingSavingsAllocation int64               `json:"remainingSavingsAllocation"`
	FreeCash                   int64               `json:"freeCash"`
	MonthlySummary             MonthlySummary      `json:"monthlySummary"`
	Allocation                 AllocationBreakdown `json:"allocation"`
	UpcomingBills              []domain.Bill       `json:"upcomingBills"`
	UpcomingEvents             []domain.Event      `json:"upcomingEvents"`
	Goals                      []domain.Goal       `json:"goals"`
	RecentActivities           []domain.Transaction `json:"recentActivities"`
}

type CategoryTotal struct {
	Category string `json:"category"`
	Total    int64  `json:"total"`
}

type BookSummary struct {
	Book    string `json:"book"`
	Income  int64  `json:"income"`
	Expense int64  `json:"expense"`
	Net     int64  `json:"net"`
}

type NetWorthData struct {
	TotalWalletBalance int64 `json:"totalWalletBalance"`
	TotalAssets        int64 `json:"totalAssets"`
	TotalOwedDebts     int64 `json:"totalOwedDebts"`
	TotalReceivables   int64 `json:"totalReceivables"`
	NetWorth           int64 `json:"netWorth"`
}

type BudgetStatus struct {
	Budget domain.Budget `json:"budget"`
	Spent  int64         `json:"spent"`
}

type ReportsData struct {
	Month          string              `json:"month"`
	MonthlySummary MonthlySummary      `json:"monthlySummary"`
	Allocation     AllocationBreakdown `json:"allocation"`
	ByCategory     []CategoryTotal     `json:"byCategory"`
	ByBook         []BookSummary       `json:"byBook"`
	NetWorth       NetWorthData        `json:"netWorth"`
	BudgetStatuses []BudgetStatus      `json:"budgetStatuses"`
}

// ComputeAllocationTargets splits integer income using exact integer math with zero rounding loss.
// Remainder goes into savings target so NeedsTarget + WantsTarget + SavingsTarget == income.
func ComputeAllocationTargets(income, needsPct, wantsPct, savingsPct int64) (needs, wants, savings int64) {
	if income <= 0 {
		return 0, 0, 0
	}
	if needsPct+wantsPct+savingsPct != 100 {
		needsPct, wantsPct = 50, 30
	}
	needs = (income * needsPct) / 100
	wants = (income * wantsPct) / 100
	savings = income - needs - wants
	return needs, wants, savings
}

// ComputeFreeCash applies the PRD rule:
// Uang bebas = saldo likuid - tagihan dan cicilan belum dibayar bulan ini - sisa alokasi tabungan.
func ComputeFreeCash(liquidBalance, unpaidBills, unpaidInstallments, remainingSavings int64) int64 {
	return liquidBalance - unpaidBills - unpaidInstallments - remainingSavings
}

// CalculateSplit splits total integer Rupiah by pctFirst ensuring exact sum: first + second == total.
func CalculateSplit(total, pctFirst int64) (first, second int64) {
	if total <= 0 {
		return 0, 0
	}
	if pctFirst < 0 {
		pctFirst = 0
	}
	if pctFirst > 100 {
		pctFirst = 100
	}
	first = (total * pctFirst) / 100
	second = total - first
	return first, second
}

// EstimateGoalMonths uses integer ceiling division to estimate months until a goal is reached.
// Returns 0 if already reached, -1 if monthlyTarget <= 0.
func EstimateGoalMonths(target, current, monthlyTarget int64) int64 {
	remaining := target - current
	if remaining <= 0 {
		return 0
	}
	if monthlyTarget <= 0 {
		return -1
	}
	return (remaining + monthlyTarget - 1) / monthlyTarget
}

func EnrichGoal(g domain.Goal, now time.Time) domain.Goal {
	if g.TargetAmount > 0 {
		pct := (g.CurrentAmount * 100) / g.TargetAmount
		if pct > 100 {
			pct = 100
		}
		g.ProgressPct = pct
	}
	months := EstimateGoalMonths(g.TargetAmount, g.CurrentAmount, g.MonthlyTarget)
	g.EstimatedMonths = months
	if months == 0 {
		g.EstimatedDoneDate = "Tercapai"
	} else if months > 0 {
		g.EstimatedDoneDate = now.AddDate(0, int(months), 0).Format("2006-01")
	}
	return g
}

func (s *FinanceService) ComputeDashboard(ctx context.Context, familyID, month string) (*DashboardData, error) {
	if month == "" {
		month = time.Now().Format("2006-01")
	}
	fam, err := s.store.GetFamily(ctx, familyID)
	if err != nil {
		return nil, err
	}
	wallets, err := s.store.ListWallets(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	txs, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	bills, err := s.store.ListBills(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	debts, err := s.store.ListDebts(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	goals, err := s.store.ListGoals(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	events, err := s.store.ListEvents(ctx, familyID, false)
	if err != nil {
		return nil, err
	}

	var totalBalance, liquidBalance int64
	for _, w := range wallets {
		totalBalance += w.BalanceIDR
		if w.IsLiquid && w.Type != "credit" {
			liquidBalance += w.BalanceIDR
		}
	}

	var totalIncome, totalExpense int64
	var needsActual, wantsActual, savingsActual int64
	for _, tx := range txs {
		if !strings.HasPrefix(tx.Date, month) {
			continue
		}
		// Transfer tidak dihitung sebagai pemasukan/pengeluaran.
		if tx.Type == "transfer" {
			if tx.AllocationGroup == "savings" {
				savingsActual += tx.AmountIDR
			}
			continue
		}
		if tx.Type == "income" {
			totalIncome += tx.AmountIDR
		} else if tx.Type == "expense" {
			totalExpense += tx.AmountIDR
			switch tx.AllocationGroup {
			case "wants":
				wantsActual += tx.AmountIDR
			case "savings":
				savingsActual += tx.AmountIDR
			default:
				needsActual += tx.AmountIDR
			}
		}
	}

	needsTarget, wantsTarget, savingsTarget := ComputeAllocationTargets(
		totalIncome, fam.AllocationNeedsPct, fam.AllocationWantsPct, fam.AllocationSavingsPct,
	)

	var unpaidBills int64
	upcomingBills := make([]domain.Bill, 0)
	for _, b := range bills {
		paidThisMonth := b.IsPaid && b.PaidMonth == month
		if !paidThisMonth {
			unpaidBills += b.Amount
			upcomingBills = append(upcomingBills, b)
		}
	}
	if len(upcomingBills) > 5 {
		upcomingBills = upcomingBills[:5]
	}

	var unpaidInstallments int64
	for _, d := range debts {
		if d.Direction == "owe" && d.RemainingAmount > 0 && d.MonthlyInstallment > 0 && d.PaidMonth != month {
			inst := d.MonthlyInstallment
			if inst > d.RemainingAmount {
				inst = d.RemainingAmount
			}
			unpaidInstallments += inst
		}
	}

	remainingSavings := savingsTarget - savingsActual
	if remainingSavings < 0 {
		remainingSavings = 0
	}

	freeCash := ComputeFreeCash(liquidBalance, unpaidBills, unpaidInstallments, remainingSavings)

	now := time.Now()
	enrichedGoals := make([]domain.Goal, 0, len(goals))
	for _, g := range goals {
		enrichedGoals = append(enrichedGoals, EnrichGoal(g, now))
	}

	upcomingEvents := make([]domain.Event, 0)
	todayStr := now.Format("2006-01-02")
	for _, e := range events {
		if len(e.StartAt) >= 10 && e.StartAt[:10] >= todayStr {
			upcomingEvents = append(upcomingEvents, e)
		}
	}
	if len(upcomingEvents) > 4 {
		upcomingEvents = upcomingEvents[:4]
	}

	recent := txs
	if len(recent) > 8 {
		recent = recent[:8]
	}

	return &DashboardData{
		Month:                      month,
		TotalBalance:               totalBalance,
		LiquidBalance:              liquidBalance,
		UnpaidBills:                unpaidBills,
		UnpaidInstallments:         unpaidInstallments,
		RemainingSavingsAllocation: remainingSavings,
		FreeCash:                   freeCash,
		MonthlySummary: MonthlySummary{
			Month:        month,
			TotalIncome:  totalIncome,
			TotalExpense: totalExpense,
			NetCashflow:  totalIncome - totalExpense,
		},
		Allocation: AllocationBreakdown{
			NeedsPct:      fam.AllocationNeedsPct,
			WantsPct:      fam.AllocationWantsPct,
			SavingsPct:    fam.AllocationSavingsPct,
			NeedsTarget:   needsTarget,
			WantsTarget:   wantsTarget,
			SavingsTarget: savingsTarget,
			NeedsActual:   needsActual,
			WantsActual:   wantsActual,
			SavingsActual: savingsActual,
		},
		UpcomingBills:    upcomingBills,
		UpcomingEvents:   upcomingEvents,
		Goals:            enrichedGoals,
		RecentActivities: recent,
	}, nil
}

func (s *FinanceService) ComputeReports(ctx context.Context, familyID, month string) (*ReportsData, error) {
	dash, err := s.ComputeDashboard(ctx, familyID, month)
	if err != nil {
		return nil, err
	}
	txs, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	assets, err := s.store.ListAssets(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	debts, err := s.store.ListDebts(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	budgets, err := s.store.ListBudgets(ctx, familyID, false)
	if err != nil {
		return nil, err
	}

	catMap := make(map[string]int64)
	bookMap := map[string]*BookSummary{
		"keluarga": {Book: "keluarga"},
		"usaha":    {Book: "usaha"},
	}

	for _, tx := range txs {
		if !strings.HasPrefix(tx.Date, month) || tx.Type == "transfer" {
			continue
		}
		bk := tx.Book
		if bk != "usaha" {
			bk = "keluarga"
		}
		if tx.Type == "income" {
			bookMap[bk].Income += tx.AmountIDR
		} else if tx.Type == "expense" {
			bookMap[bk].Expense += tx.AmountIDR
			catMap[tx.Category] += tx.AmountIDR
		}
	}

	byCat := make([]CategoryTotal, 0, len(catMap))
	for k, v := range catMap {
		byCat = append(byCat, CategoryTotal{Category: k, Total: v})
	}
	sort.Slice(byCat, func(i, j int) bool { return byCat[i].Total > byCat[j].Total })

	byBook := []BookSummary{
		{Book: "keluarga", Income: bookMap["keluarga"].Income, Expense: bookMap["keluarga"].Expense, Net: bookMap["keluarga"].Income - bookMap["keluarga"].Expense},
		{Book: "usaha", Income: bookMap["usaha"].Income, Expense: bookMap["usaha"].Expense, Net: bookMap["usaha"].Income - bookMap["usaha"].Expense},
	}

	var totalAssets, totalOwed, totalReceivables int64
	for _, a := range assets {
		totalAssets += a.ValueAmount
	}
	for _, d := range debts {
		if d.Direction == "owed" {
			totalReceivables += d.RemainingAmount
		} else {
			totalOwed += d.RemainingAmount
		}
	}

	budgetStatuses := make([]BudgetStatus, 0, len(budgets))
	for _, b := range budgets {
		if b.Month != "" && b.Month != month {
			continue
		}
		budgetStatuses = append(budgetStatuses, BudgetStatus{
			Budget: b,
			Spent:  catMap[b.Category],
		})
	}

	return &ReportsData{
		Month:          month,
		MonthlySummary: dash.MonthlySummary,
		Allocation:     dash.Allocation,
		ByCategory:     byCat,
		ByBook:         byBook,
		NetWorth: NetWorthData{
			TotalWalletBalance: dash.TotalBalance,
			TotalAssets:        totalAssets,
			TotalOwedDebts:     totalOwed,
			TotalReceivables:   totalReceivables,
			NetWorth:           dash.TotalBalance + totalAssets + totalReceivables - totalOwed,
		},
		BudgetStatuses: budgetStatuses,
	}, nil
}

func (s *FinanceService) CreateTransaction(ctx context.Context, familyID string, tx *domain.Transaction, actor *domain.Member) (*domain.Transaction, bool, error) {
	if tx.Amount <= 0 {
		return nil, false, errors.New("nominal harus lebih besar dari 0")
	}
	if tx.Type != "income" && tx.Type != "expense" && tx.Type != "transfer" {
		return nil, false, errors.New("tipe transaksi harus income, expense, atau transfer")
	}
	if tx.WalletID == "" {
		return nil, false, errors.New("wallet sumber wajib dipilih")
	}
	if tx.Type == "transfer" && (tx.ToWalletID == "" || tx.ToWalletID == tx.WalletID) {
		return nil, false, errors.New("wallet tujuan transfer wajib berbeda dari wallet sumber")
	}
	if tx.Book != "usaha" {
		tx.Book = "keluarga"
	}
	if tx.AllocationGroup != "needs" && tx.AllocationGroup != "wants" && tx.AllocationGroup != "savings" {
		if tx.Type == "transfer" {
			tx.AllocationGroup = "savings"
		} else {
			tx.AllocationGroup = "needs"
		}
	}
	if tx.Category == "" {
		if tx.Type == "transfer" {
			tx.Category = "Transfer"
		} else if tx.Type == "income" {
			tx.Category = "Pemasukan Lainnya"
		} else {
			tx.Category = "Pengeluaran Lainnya"
		}
	}
	if tx.Date == "" {
		tx.Date = time.Now().Format("2006-01-02")
	}
	tx.ID = "tx-" + uuid.NewString()[:8]
	tx.CreatedBy = actor.UID
	tx.CreatedByName = actor.DisplayName
	tx.CreatedAt = time.Now()
	return s.store.CreateTransactionAtomic(ctx, familyID, tx, actor)
}

func (s *FinanceService) SyncOfflineTransactions(ctx context.Context, familyID string, txs []domain.Transaction, actor *domain.Member) (created []domain.Transaction, deduplicated int, errs []string) {
	for i := range txs {
		item := txs[i]
		res, wasDup, err := s.CreateTransaction(ctx, familyID, &item, actor)
		if err != nil {
			errs = append(errs, fmt.Sprintf("item %d: %s", i+1, err.Error()))
			continue
		}
		if wasDup {
			deduplicated++
		} else {
			created = append(created, *res)
		}
	}
	return created, deduplicated, errs
}

func (s *FinanceService) PayBill(ctx context.Context, familyID, billID, walletID string, actor *domain.Member) (*domain.Bill, *domain.Transaction, error) {
	bill, err := s.store.GetBill(ctx, familyID, billID)
	if err != nil {
		return nil, nil, err
	}
	if walletID == "" {
		walletID = bill.WalletID
	}
	month := time.Now().Format("2006-01")
	tx := &domain.Transaction{
		Type:            "expense",
		Book:            "keluarga",
		WalletID:        walletID,
		Category:        "Tagihan " + bill.Category,
		AllocationGroup: "needs",
		Amount:          bill.Amount,
		Note:            "Pembayaran tagihan " + bill.Name,
		Date:            time.Now().Format("2006-01-02"),
	}
	createdTx, _, err := s.CreateTransaction(ctx, familyID, tx, actor)
	if err != nil {
		return nil, nil, err
	}
	bill.IsPaid = true
	bill.PaidMonth = month
	bill.WalletID = walletID
	if err := s.store.SaveBill(ctx, familyID, bill, actor, "update"); err != nil {
		return nil, nil, err
	}
	return bill, createdTx, nil
}

func (s *FinanceService) PayDebt(ctx context.Context, familyID, debtID, walletID string, amount int64, actor *domain.Member) (*domain.Debt, *domain.Transaction, error) {
	debt, err := s.store.GetDebt(ctx, familyID, debtID)
	if err != nil {
		return nil, nil, err
	}
	if amount <= 0 {
		amount = debt.MonthlyInstallment
	}
	if amount <= 0 || amount > debt.RemainingAmount {
		amount = debt.RemainingAmount
	}
	if amount <= 0 {
		return debt, nil, errors.New("cicilan atau utang ini sudah lunas")
	}
	txType := "expense"
	cat := "Cicilan & Utang"
	if debt.Direction == "owed" {
		txType = "income"
		cat = "Pelunasan Piutang"
	}
	tx := &domain.Transaction{
		Type:            txType,
		Book:            "keluarga",
		WalletID:        walletID,
		Category:        cat,
		AllocationGroup: "needs",
		Amount:          amount,
		Note:            "Pembayaran " + debt.Name,
		Date:            time.Now().Format("2006-01-02"),
	}
	createdTx, _, err := s.CreateTransaction(ctx, familyID, tx, actor)
	if err != nil {
		return nil, nil, err
	}
	debt.RemainingAmount -= amount
	if debt.RemainingAmount < 0 {
		debt.RemainingAmount = 0
	}
	debt.PaidMonth = time.Now().Format("2006-01")
	if err := s.store.SaveDebt(ctx, familyID, debt, actor, "update"); err != nil {
		return nil, nil, err
	}
	return debt, createdTx, nil
}

func (s *FinanceService) ContributeGoal(ctx context.Context, familyID, goalID, walletID string, amount int64, actor *domain.Member) (*domain.Goal, error) {
	if amount <= 0 {
		return nil, errors.New("nominal setoran harus lebih dari 0")
	}
	goal, err := s.store.GetGoal(ctx, familyID, goalID)
	if err != nil {
		return nil, err
	}
	if walletID != "" {
		tx := &domain.Transaction{
			Type:            "expense",
			Book:            "keluarga",
			WalletID:        walletID,
			Category:        "Tabungan Goal",
			AllocationGroup: "savings",
			Amount:          amount,
			Note:            "Setoran goal: " + goal.Name,
			Date:            time.Now().Format("2006-01-02"),
		}
		if _, _, err := s.CreateTransaction(ctx, familyID, tx, actor); err != nil {
			return nil, err
		}
	}
	goal.CurrentAmount += amount
	if err := s.store.SaveGoal(ctx, familyID, goal, actor, "update"); err != nil {
		return nil, err
	}
	enriched := EnrichGoal(*goal, time.Now())
	return &enriched, nil
}
