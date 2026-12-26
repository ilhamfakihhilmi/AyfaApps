package handler

import (
	"firebase.google.com/go/v4/auth"
	"github.com/gin-gonic/gin"

	"ayfa-api/internal/config"
	"ayfa-api/internal/middleware"
	"ayfa-api/internal/repository"
	"ayfa-api/internal/service"
)

func BuildRouter(cfg *config.Config, store repository.Store, fbAuth *auth.Client) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(middleware.CORS(cfg.CORSOrigin))

	fin := service.NewFinanceService(store)
	fam := service.NewFamilyService(store)
	prv := service.NewPrivateService(store, cfg.EncryptionKey, cfg.PrivateSessionSecret)
	tools := service.NewToolsService(store, fin)
	h := NewAPIHandler(cfg.AppMode, store, fin, fam, prv, tools)

	v1 := r.Group("/api/v1")
	v1.GET("/health", h.Health)
	v1.GET("/auth/dev-accounts", h.DevAccounts)
	v1.POST("/auth/dev-register", h.DevRegister)

	authed := v1.Group("")
	authed.Use(middleware.Auth(cfg.AppMode, fbAuth, store))
	authed.GET("/me", h.Me)
	authed.PUT("/me/preferences", h.UpdatePreferences)
	authed.POST("/families", h.CreateFamily)
	authed.POST("/invites/accept", h.AcceptInvite)

	// Private space strictly scoped to caller uid
	prvGrp := authed.Group("/private")
	prvGrp.GET("/status", h.PrivateStatus)
	prvGrp.POST("/pin/setup", h.PrivateSetupPIN)
	prvGrp.POST("/pin/verify", h.PrivateVerifyPIN)
	prvGrp.GET("/items", h.ListPrivateItems)
	prvGrp.POST("/items", h.CreatePrivateItem)
	prvGrp.DELETE("/items/:id", h.DeletePrivateItem)

	// Family-scoped routes (verified membership)
	famGrp := authed.Group("/families/:familyId")
	famGrp.Use(middleware.FamilyMember(store))
	famGrp.GET("", h.GetFamily)
	famGrp.PUT("/settings", h.UpdateFamilySettings)
	famGrp.GET("/members", h.ListMembers)
	famGrp.GET("/invites", h.ListInvites)
	famGrp.POST("/invites", h.CreateInvite)
	famGrp.GET("/stream", h.Stream)

	famGrp.GET("/dashboard", h.Dashboard)
	famGrp.GET("/reports", h.Reports)

	famGrp.GET("/wallets", h.ListWallets)
	famGrp.POST("/wallets", h.CreateWallet)
	famGrp.PUT("/wallets/:id", h.UpdateWallet)
	famGrp.DELETE("/wallets/:id", h.DeleteWallet)

	famGrp.GET("/transactions", h.ListTransactions)
	famGrp.POST("/transactions", h.CreateTransaction)
	famGrp.POST("/transactions/sync", h.SyncTransactions)
	famGrp.DELETE("/transactions/:id", h.DeleteTransaction)

	famGrp.GET("/budgets", h.ListBudgets)
	famGrp.POST("/budgets", h.CreateBudget)
	famGrp.DELETE("/budgets/:id", h.DeleteBudget)

	famGrp.GET("/bills", h.ListBills)
	famGrp.POST("/bills", h.CreateBill)
	famGrp.POST("/bills/:id/pay", h.PayBill)
	famGrp.DELETE("/bills/:id", h.DeleteBill)

	famGrp.GET("/debts", h.ListDebts)
	famGrp.POST("/debts", h.CreateDebt)
	famGrp.POST("/debts/:id/pay", h.PayDebt)
	famGrp.DELETE("/debts/:id", h.DeleteDebt)

	famGrp.GET("/goals", h.ListGoals)
	famGrp.POST("/goals", h.CreateGoal)
	famGrp.POST("/goals/:id/contribute", h.ContributeGoal)
	famGrp.DELETE("/goals/:id", h.DeleteGoal)

	famGrp.GET("/assets", h.ListAssets)
	famGrp.POST("/assets", h.CreateAsset)
	famGrp.DELETE("/assets/:id", h.DeleteAsset)

	famGrp.GET("/events", h.ListEvents)
	famGrp.POST("/events", h.CreateEvent)
	famGrp.PUT("/events/:id", h.UpdateEvent)
	famGrp.DELETE("/events/:id", h.DeleteEvent)
	famGrp.GET("/events.ics", h.ExportICS)

	famGrp.GET("/tasks", h.ListTasks)
	famGrp.POST("/tasks", h.CreateTask)
	famGrp.PUT("/tasks/:id", h.UpdateTask)
	famGrp.DELETE("/tasks/:id", h.DeleteTask)

	famGrp.GET("/shopping", h.ListShopping)
	famGrp.POST("/shopping", h.CreateShopping)
	famGrp.PUT("/shopping/:id", h.UpdateShopping)
	famGrp.DELETE("/shopping/:id", h.DeleteShopping)

	famGrp.GET("/links", h.ListLinks)
	famGrp.POST("/links", h.CreateLink)
	famGrp.DELETE("/links/:id", h.DeleteLink)

	famGrp.GET("/vehicles", h.ListVehicles)
	famGrp.POST("/vehicles", h.CreateVehicle)
	famGrp.PUT("/vehicles/:id", h.UpdateVehicle)
	famGrp.DELETE("/vehicles/:id", h.DeleteVehicle)

	famGrp.GET("/service-logs", h.ListServiceLogs)
	famGrp.POST("/service-logs", h.CreateServiceLog)
	famGrp.DELETE("/service-logs/:id", h.DeleteServiceLog)

	famGrp.GET("/home-assets", h.ListHomeAssets)
	famGrp.POST("/home-assets", h.CreateHomeAsset)
	famGrp.DELETE("/home-assets/:id", h.DeleteHomeAsset)

	famGrp.GET("/conversation-cards", h.ConversationCards)
	famGrp.GET("/journals", h.ListJournals)
	famGrp.POST("/journals", h.CreateJournal)
	famGrp.DELETE("/journals/:id", h.DeleteJournal)

	famGrp.GET("/timeline", h.ListTimeline)
	famGrp.POST("/timeline", h.CreateTimeline)
	famGrp.DELETE("/timeline/:id", h.DeleteTimeline)

	famGrp.GET("/approvals", h.ListApprovals)
	famGrp.POST("/approvals", h.CreateApproval)
	famGrp.POST("/approvals/:id/decide", h.DecideApproval)

	famGrp.GET("/splits", h.ListSplits)
	famGrp.POST("/splits", h.CreateSplit)
	famGrp.POST("/splits/:id/settle", h.SettleSplit)

	famGrp.POST("/ai/chat", h.AIChat)
	famGrp.POST("/tools/scan-receipt", h.ScanReceipt)
	famGrp.POST("/tools/import", h.ImportTransactions)
	famGrp.GET("/tools/export.xlsx", h.ExportExcel)
	famGrp.GET("/tools/export.csv", h.ExportCSV)
	famGrp.GET("/tools/google-sheets", h.GoogleSheets)
	famGrp.GET("/search", h.Search)
	famGrp.GET("/trash", h.Trash)
	famGrp.POST("/trash/restore", h.Restore)

	return r
}
