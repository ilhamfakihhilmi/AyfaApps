package service

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"sort"
	"strconv"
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

type TransactionFilter struct {
	Month     string // YYYY-MM (or "" / "all")
	Book      string // all | keluarga | usaha
	Type      string // all | income | expense | transfer
	Category        string
	WalletID        string
	CreatedBy       string
	ReimburseStatus string // all | any | pending | reimbursed | none
	Query           string
	Cursor    string
	Limit     int
}

type TransactionPageSummary struct {
	TotalIncome           int64 `json:"totalIncome"`
	TotalExpense          int64 `json:"totalExpense"`
	NetCashflow           int64 `json:"netCashflow"`
	TransferTotal         int64 `json:"transferTotal"`
	TransferCount         int   `json:"transferCount"`
	ReimbursePendingTotal int64 `json:"reimbursePendingTotal"`
	ReimbursePendingCount int   `json:"reimbursePendingCount"`
	ReimburseDoneTotal    int64 `json:"reimburseDoneTotal"`
	ReimburseDoneCount    int   `json:"reimburseDoneCount"`
}

type DailyTransactionTotal struct {
	Date    string `json:"date"`
	Income  int64  `json:"income"`
	Expense int64  `json:"expense"`
	Net     int64  `json:"net"`
	Count   int    `json:"count"`
}

type TransactionPageResponse struct {
	Items               []domain.Transaction             `json:"items"`
	NextCursor          string                           `json:"nextCursor"`
	HasMore             bool                             `json:"hasMore"`
	TotalCount          int                              `json:"totalCount"`
	Summary             TransactionPageSummary           `json:"summary"`
	DailyTotals         map[string]DailyTransactionTotal `json:"dailyTotals"`
	AvailableCategories []string                         `json:"availableCategories"`
	Timezone            string                           `json:"timezone"`
}

func encodeTxCursor(tx domain.Transaction) string {
	raw := fmt.Sprintf("%s|%d|%s", tx.Date, tx.CreatedAt.UnixNano(), tx.ID)
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeTxCursor(cur string) (date string, unixNano int64, id string, ok bool) {
	if strings.TrimSpace(cur) == "" {
		return "", 0, "", false
	}
	b, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(cur))
	if err != nil {
		return "", 0, "", false
	}
	parts := strings.SplitN(string(b), "|", 3)
	if len(parts) != 3 {
		return "", 0, "", false
	}
	ns, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil {
		return "", 0, "", false
	}
	return parts[0], ns, parts[2], true
}

func txComesAfterCursor(tx domain.Transaction, cDate string, cNano int64, cID string) bool {
	if tx.Date != cDate {
		return tx.Date < cDate
	}
	tNano := tx.CreatedAt.UnixNano()
	if tNano != cNano {
		return tNano < cNano
	}
	return tx.ID < cID
}

func (s *FinanceService) QueryTransactionsPage(ctx context.Context, familyID string, f TransactionFilter) (*TransactionPageResponse, error) {
	tz := "Asia/Jakarta"
	if fam, err := s.store.GetFamily(ctx, familyID); err == nil && fam != nil && strings.TrimSpace(fam.Timezone) != "" {
		tz = fam.Timezone
	}
	allItems, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}

	limit := f.Limit
	if limit <= 0 {
		limit = 25
	}
	if limit > 100 {
		limit = 100
	}

	book := strings.ToLower(strings.TrimSpace(f.Book))
	txType := strings.ToLower(strings.TrimSpace(f.Type))
	month := strings.TrimSpace(f.Month)
	catFilter := strings.ToLower(strings.TrimSpace(f.Category))
	walletFilter := strings.TrimSpace(f.WalletID)
	creatorFilter := strings.ToLower(strings.TrimSpace(f.CreatedBy))
	reimburseFilter := strings.ToLower(strings.TrimSpace(f.ReimburseStatus))
	q := strings.ToLower(strings.TrimSpace(f.Query))

	catSet := make(map[string]bool)
	filtered := make([]domain.Transaction, 0, len(allItems))
	daily := make(map[string]DailyTransactionTotal)
	var summary TransactionPageSummary

	for _, tx := range allItems {
		if tx.Category != "" {
			catSet[tx.Category] = true
		}
		if month != "" && month != "all" && !strings.HasPrefix(tx.Date, month) {
			continue
		}
		if book != "" && book != "all" && tx.Book != book {
			continue
		}
		if txType != "" && txType != "all" && tx.Type != txType {
			continue
		}
		if catFilter != "" && catFilter != "all" && strings.ToLower(strings.TrimSpace(tx.Category)) != catFilter {
			continue
		}
		if walletFilter != "" && walletFilter != "all" && tx.WalletID != walletFilter && tx.ToWalletID != walletFilter {
			continue
		}
		if creatorFilter != "" && creatorFilter != "all" &&
			strings.ToLower(tx.CreatedBy) != creatorFilter &&
			strings.ToLower(strings.TrimSpace(tx.CreatedByName)) != creatorFilter {
			continue
		}
		if q != "" {
			hay := strings.ToLower(tx.Category + " " + tx.Note + " " + tx.WalletName + " " + tx.ToWalletName + " " + tx.CreatedByName + " " + tx.RawText)
			if !strings.Contains(hay, q) {
				continue
			}
		}

		// Accumulate reimburse counters BEFORE filtering by reimburseFilter so both totals stay visible when quick-filtering.
		switch normalizeReimburseStatus(tx.ReimburseStatus) {
		case "pending":
			summary.ReimbursePendingTotal += tx.AmountIDR
			summary.ReimbursePendingCount++
		case "reimbursed":
			summary.ReimburseDoneTotal += tx.AmountIDR
			summary.ReimburseDoneCount++
		}

		if reimburseFilter != "" && reimburseFilter != "all" {
			st := normalizeReimburseStatus(tx.ReimburseStatus)
			switch reimburseFilter {
			case "any":
				if st == "" {
					continue
				}
			case "pending":
				if st != "pending" {
					continue
				}
			case "reimbursed":
				if st != "reimbursed" {
					continue
				}
			case "none":
				if st != "" {
					continue
				}
			}
		}

		filtered = append(filtered, tx)

		// Compute summary & daily totals across ALL matching records (transfers excluded from income/expense/net).
		dt := daily[tx.Date]
		dt.Date = tx.Date
		dt.Count++
		switch tx.Type {
		case "income":
			summary.TotalIncome += tx.AmountIDR
			dt.Income += tx.AmountIDR
		case "expense":
			summary.TotalExpense += tx.AmountIDR
			dt.Expense += tx.AmountIDR
		case "transfer":
			summary.TransferTotal += tx.AmountIDR
			summary.TransferCount++
		}
		dt.Net = dt.Income - dt.Expense
		daily[tx.Date] = dt
	}
	summary.NetCashflow = summary.TotalIncome - summary.TotalExpense

	// Deterministic sort: Date DESC, CreatedAt DESC, ID DESC
	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].Date != filtered[j].Date {
			return filtered[i].Date > filtered[j].Date
		}
		ti, tj := filtered[i].CreatedAt.UnixNano(), filtered[j].CreatedAt.UnixNano()
		if ti != tj {
			return ti > tj
		}
		return filtered[i].ID > filtered[j].ID
	})

	// Cursor slicing
	startIdx := 0
	if cDate, cNano, cID, ok := decodeTxCursor(f.Cursor); ok {
		startIdx = len(filtered)
		for i, tx := range filtered {
			if txComesAfterCursor(tx, cDate, cNano, cID) {
				startIdx = i
				break
			}
		}
	}

	pageItems := make([]domain.Transaction, 0, limit)
	hasMore := false
	nextCursor := ""
	if startIdx < len(filtered) {
		endIdx := startIdx + limit
		if endIdx < len(filtered) {
			hasMore = true
		} else {
			endIdx = len(filtered)
		}
		pageItems = append(pageItems, filtered[startIdx:endIdx]...)
		if hasMore && len(pageItems) > 0 {
			nextCursor = encodeTxCursor(pageItems[len(pageItems)-1])
		}
	}

	availCats := make([]string, 0, len(catSet))
	for k := range catSet {
		availCats = append(availCats, k)
	}
	sort.Strings(availCats)

	return &TransactionPageResponse{
		Items:               pageItems,
		NextCursor:          nextCursor,
		HasMore:             hasMore,
		TotalCount:          len(filtered),
		Summary:             summary,
		DailyTotals:         daily,
		AvailableCategories: availCats,
		Timezone:            tz,
	}, nil
}

func normalizeReimburseStatus(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "pending":
		return "pending"
	case "reimbursed":
		return "reimbursed"
	default:
		return ""
	}
}

func applyReimburseFields(tx *domain.Transaction) {
	tx.ReimburseStatus = normalizeReimburseStatus(tx.ReimburseStatus)
	if tx.ReimburseStatus == "reimbursed" {
		if tx.ReimbursedAt == nil {
			now := time.Now()
			tx.ReimbursedAt = &now
		}
	} else {
		tx.ReimbursedAt = nil
	}
}

func normalizeTxTime(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if t, err := time.Parse("15:04", s); err == nil {
		return t.Format("15:04")
	}
	return ""
}

func (s *FinanceService) familyNow(ctx context.Context, familyID string) time.Time {
	now := time.Now()
	tz := "Asia/Jakarta"
	if fam, err := s.store.GetFamily(ctx, familyID); err == nil && fam != nil && strings.TrimSpace(fam.Timezone) != "" {
		tz = strings.TrimSpace(fam.Timezone)
	}
	if loc, err := time.LoadLocation(tz); err == nil {
		return now.In(loc)
	}
	return now
}

func (s *FinanceService) UpdateTransaction(ctx context.Context, familyID, txID string, patch *domain.Transaction, learnCategory bool, learnKeyword string, actor *domain.Member) (*domain.Transaction, error) {
	if patch.Amount <= 0 {
		return nil, errors.New("nominal harus lebih besar dari 0")
	}
	if patch.Type != "income" && patch.Type != "expense" && patch.Type != "transfer" {
		return nil, errors.New("tipe transaksi harus income, expense, atau transfer")
	}
	if patch.WalletID == "" {
		return nil, errors.New("wallet sumber wajib dipilih")
	}
	if patch.Type == "transfer" && (patch.ToWalletID == "" || patch.ToWalletID == patch.WalletID) {
		return nil, errors.New("wallet tujuan transfer wajib berbeda dari wallet sumber")
	}
	if patch.Book != "usaha" {
		patch.Book = "keluarga"
	}
	if patch.AllocationGroup != "needs" && patch.AllocationGroup != "wants" && patch.AllocationGroup != "savings" {
		if patch.Type == "transfer" {
			patch.AllocationGroup = "savings"
		} else {
			patch.AllocationGroup = "needs"
		}
	}
	if strings.TrimSpace(patch.Category) == "" {
		if patch.Type == "transfer" {
			patch.Category = "Transfer"
		} else if patch.Type == "income" {
			patch.Category = "Pemasukan Lainnya"
		} else {
			patch.Category = "Pengeluaran Lainnya"
		}
	} else {
		patch.Category = strings.TrimSpace(patch.Category)
	}
	if strings.TrimSpace(patch.Date) == "" {
		patch.Date = s.familyNow(ctx, familyID).Format("2006-01-02")
	}
	patch.Time = normalizeTxTime(patch.Time)
	applyReimburseFields(patch)
	patch.ID = txID
	updated, err := s.store.UpdateTransactionAtomic(ctx, familyID, patch, actor)
	if err != nil {
		return nil, err
	}
	if learnCategory && updated.Type != "transfer" && updated.Category != "" {
		kw := normalizeKeyword(firstNonEmpty(learnKeyword, extractLearnKeyword(updated.Note)))
		if len(kw) >= 2 {
			if fam, err := s.store.GetFamily(ctx, familyID); err == nil && fam != nil {
				if fam.CategoryRules == nil {
					fam.CategoryRules = make(map[string]string)
				}
				if len(fam.CategoryRules) < 200 {
					fam.CategoryRules[kw] = updated.Category
					_ = s.store.UpdateFamily(ctx, fam)
				}
			}
		}
	}
	return updated, nil
}

func (s *FinanceService) UpdateTransactionReimburseStatus(ctx context.Context, familyID, txID, status string, actor *domain.Member) (*domain.Transaction, error) {
	allItems, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}
	var target *domain.Transaction
	for i := range allItems {
		if allItems[i].ID == txID {
			cp := allItems[i]
			target = &cp
			break
		}
	}
	if target == nil {
		return nil, repository.ErrNotFound
	}
	target.ReimburseStatus = normalizeReimburseStatus(status)
	applyReimburseFields(target)
	return s.store.UpdateTransactionAtomic(ctx, familyID, target, actor)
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
	famNow := s.familyNow(ctx, familyID)
	if tx.Date == "" {
		tx.Date = famNow.Format("2006-01-02")
	}
	tx.Time = normalizeTxTime(tx.Time)
	if tx.Time == "" {
		tx.Time = famNow.Format("15:04")
	}
	applyReimburseFields(tx)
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

type BulkDeleteTransactionsInput struct {
	Scope  string `json:"scope"`  // all | year | month | date
	Value  string `json:"value"`  // "" | YYYY | YYYY-MM | YYYY-MM-DD
	Book   string `json:"book"`   // all | keluarga | usaha
	DryRun bool   `json:"dryRun"`
}

type BulkDeleteTransactionsResult struct {
	Scope         string `json:"scope"`
	Value         string `json:"value"`
	Book          string `json:"book"`
	DryRun        bool   `json:"dryRun"`
	MatchedCount  int    `json:"matchedCount"`
	DeletedCount  int    `json:"deletedCount"`
	FailedCount   int    `json:"failedCount"`
	TotalIncome   int64  `json:"totalIncome"`
	TotalExpense  int64  `json:"totalExpense"`
	TransferCount int    `json:"transferCount"`
}

func (s *FinanceService) BulkDeleteTransactions(ctx context.Context, familyID string, in BulkDeleteTransactionsInput, actor *domain.Member) (*BulkDeleteTransactionsResult, error) {
	scope := strings.ToLower(strings.TrimSpace(in.Scope))
	val := strings.TrimSpace(in.Value)
	book := strings.ToLower(strings.TrimSpace(in.Book))
	if book != "keluarga" && book != "usaha" {
		book = "all"
	}

	switch scope {
	case "all":
		val = ""
	case "year":
		yr, err := strconv.Atoi(val)
		if len(val) != 4 || err != nil || yr < 1900 || yr > 2100 {
			return nil, errors.New("format tahun tidak valid (gunakan YYYY, mis. 2026)")
		}
	case "month":
		if _, err := time.Parse("2006-01", val); err != nil {
			return nil, errors.New("format bulan tidak valid (gunakan YYYY-MM, mis. 2026-12)")
		}
	case "date":
		if _, err := time.Parse("2006-01-02", val); err != nil {
			return nil, errors.New("format tanggal tidak valid (gunakan YYYY-MM-DD, mis. 2026-12-28)")
		}
	default:
		return nil, errors.New("cakupan hapus harus all, year, month, atau date")
	}

	allItems, err := s.store.ListTransactions(ctx, familyID, false)
	if err != nil {
		return nil, err
	}

	res := &BulkDeleteTransactionsResult{
		Scope:  scope,
		Value:  val,
		Book:   book,
		DryRun: in.DryRun,
	}
	matched := make([]domain.Transaction, 0)
	for _, tx := range allItems {
		if book != "all" && tx.Book != book {
			continue
		}
		isMatch := false
		switch scope {
		case "all":
			isMatch = true
		case "year", "month":
			isMatch = strings.HasPrefix(tx.Date, val+"-") || tx.Date == val
		case "date":
			isMatch = tx.Date == val || strings.HasPrefix(tx.Date, val+"T")
		}
		if !isMatch {
			continue
		}
		matched = append(matched, tx)
		res.MatchedCount++
		switch tx.Type {
		case "income":
			res.TotalIncome += tx.AmountIDR
		case "expense":
			res.TotalExpense += tx.AmountIDR
		case "transfer":
			res.TransferCount++
		}
	}

	if in.DryRun {
		return res, nil
	}

	for _, tx := range matched {
		if err := s.store.SoftDeleteTransactionAtomic(ctx, familyID, tx.ID, actor); err != nil {
			res.FailedCount++
			continue
		}
		res.DeletedCount++
	}
	return res, nil
}
