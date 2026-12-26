package handler

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/middleware"
	"ayfa-api/internal/reference"
	"ayfa-api/internal/service"
)

// --- Si Kecil (Tahap 1: Profil Anak & Mode Kehamilan) ---

func (h *APIHandler) ListChildren(c *gin.Context) {
	items, err := h.store.ListChildren(c.Request.Context(), c.Param("familyId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateChild(c *gin.Context) {
	var req service.CreateChildInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data anak tidak valid")
		return
	}
	ch, err := h.child.CreateChild(c.Request.Context(), c.Param("familyId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, ch)
}

func (h *APIHandler) UpdateChild(c *gin.Context) {
	var req service.UpdateChildInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pembaruan anak tidak valid")
		return
	}
	ch, err := h.child.UpdateChild(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) DeleteChild(c *gin.Context) {
	if err := h.child.DeleteChild(c.Request.Context(), c.Param("familyId"), c.Param("childId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) MarkChildBorn(c *gin.Context) {
	var req service.MarkBornInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data kelahiran tidak valid")
		return
	}
	ch, err := h.child.MarkBorn(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) LinkDeliveryGoal(c *gin.Context) {
	var req service.LinkDeliveryGoalInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data budget persalinan tidak valid")
		return
	}
	ch, goal, err := h.child.LinkOrCreateDeliveryGoal(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"child": ch, "goal": goal})
}

func (h *APIHandler) AddChecklistItem(c *gin.Context) {
	var req struct {
		Category string `json:"category"`
		Title    string `json:"title"`
		Note     string `json:"note"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data checklist tidak valid")
		return
	}
	ch, err := h.child.AddChecklistItem(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req.Category, req.Title, req.Note, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) UpdateChecklistItem(c *gin.Context) {
	var req struct {
		Checked *bool   `json:"checked"`
		Title   *string `json:"title"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pembaruan checklist tidak valid")
		return
	}
	ch, err := h.child.UpdateChecklistItem(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("itemId"), req.Checked, req.Title, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) DeleteChecklistItem(c *gin.Context) {
	ch, err := h.child.DeleteChecklistItem(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("itemId"), middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "DELETE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) AddNameIdea(c *gin.Context) {
	var req struct {
		Name    string `json:"name"`
		Gender  string `json:"gender"`
		Meaning string `json:"meaning"`
		Note    string `json:"note"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data ide nama tidak valid")
		return
	}
	ch, err := h.child.AddNameIdea(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req.Name, req.Gender, req.Meaning, req.Note, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) RateNameIdea(c *gin.Context) {
	var req struct {
		Rating int `json:"rating"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Rating tidak valid")
		return
	}
	ch, err := h.child.RateNameIdea(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("ideaId"), req.Rating, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) ChooseNameIdea(c *gin.Context) {
	var req struct {
		Chosen bool `json:"chosen"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Permintaan tidak valid")
		return
	}
	ch, err := h.child.ChooseNameIdea(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("ideaId"), req.Chosen, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) DeleteNameIdea(c *gin.Context) {
	ch, err := h.child.DeleteNameIdea(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("ideaId"), middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "DELETE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) ListPregnancyVisits(c *gin.Context) {
	items, err := h.store.ListPregnancyVisits(c.Request.Context(), c.Param("familyId"), c.Param("childId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreatePregnancyVisit(c *gin.Context) {
	var req domain.PregnancyVisit
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data kontrol kehamilan tidak valid")
		return
	}
	v, err := h.child.CreatePregnancyVisit(c.Request.Context(), c.Param("familyId"), c.Param("childId"), &req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, v)
}

func (h *APIHandler) DeletePregnancyVisit(c *gin.Context) {
	if err := h.child.DeletePregnancyVisit(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("visitId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

// --- Tahap 2: Catat Harian, Offline Sync & Stok ASIP (FIFO) ---

func (h *APIHandler) ListChildActivities(c *gin.Context) {
	items, err := h.store.ListChildActivities(c.Request.Context(), c.Param("familyId"), c.Param("childId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	date := strings.TrimSpace(c.Query("date"))
	if date == "" {
		OK(c, items)
		return
	}
	filtered := make([]domain.ChildActivity, 0, len(items))
	for _, a := range items {
		if strings.HasPrefix(a.StartedAt, date) {
			filtered = append(filtered, a)
		}
	}
	OK(c, filtered)
}

func (h *APIHandler) ChildDailySummary(c *gin.Context) {
	sum, err := h.child.ComputeDailySummary(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Query("date"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, sum)
}

func (h *APIHandler) CreateChildActivity(c *gin.Context) {
	var req domain.ChildActivity
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data aktivitas anak tidak valid")
		return
	}
	created, wasDup, err := h.child.CreateActivity(c.Request.Context(), c.Param("familyId"), c.Param("childId"), &req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	if wasDup {
		OK(c, gin.H{"activity": created, "deduplicated": true})
		return
	}
	Created(c, created)
}

func (h *APIHandler) SyncChildActivities(c *gin.Context) {
	var req struct {
		Activities []domain.ChildActivity `json:"activities"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Daftar aktivitas offline tidak valid")
		return
	}
	created, dedup, errs := h.child.SyncOfflineActivities(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req.Activities, middleware.CurrentActor(c))
	OK(c, gin.H{
		"createdCount": len(created),
		"deduplicated": dedup,
		"created":      created,
		"errors":       errs,
	})
}

func (h *APIHandler) DeleteChildActivity(c *gin.Context) {
	if err := h.child.DeleteActivity(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("activityId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ListMilkStock(c *gin.Context) {
	items, err := h.store.ListMilkStock(c.Request.Context(), c.Param("familyId"), c.Param("childId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) AddMilkStock(c *gin.Context) {
	var req domain.MilkStockBatch
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data stok ASIP tidak valid")
		return
	}
	b, err := h.child.AddMilkStock(c.Request.Context(), c.Param("familyId"), c.Param("childId"), &req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, b)
}

func (h *APIHandler) ConsumeMilkStock(c *gin.Context) {
	var req struct {
		AmountMl       int    `json:"amountMl"`
		RecordActivity bool   `json:"recordActivity"`
		Notes          string `json:"notes"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pemakaian ASIP tidak valid")
		return
	}
	res, err := h.child.ConsumeMilkStockFIFO(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req.AmountMl, req.RecordActivity, req.Notes, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CONSUME_FAILED", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) DeleteMilkStock(c *gin.Context) {
	if err := h.child.DeleteMilkStock(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("batchId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

// --- Tahap 3: Referensi Resmi, Tumbuh Kembang (WHO) & Imunisasi (IDAI/Kemenkes) ---

func (h *APIHandler) GetSiKecilReference(c *gin.Context) {
	OK(c, reference.GetSiKecilReference())
}

func (h *APIHandler) ListGrowthRecords(c *gin.Context) {
	items, err := h.store.ListGrowthRecords(c.Request.Context(), c.Param("familyId"), c.Param("childId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateGrowthRecord(c *gin.Context) {
	var req domain.GrowthRecord
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pengukuran tumbuh kembang tidak valid")
		return
	}
	rec, err := h.child.CreateGrowthRecord(c.Request.Context(), c.Param("familyId"), c.Param("childId"), &req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, rec)
}

func (h *APIHandler) DeleteGrowthRecord(c *gin.Context) {
	if err := h.child.DeleteGrowthRecord(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("recordId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ListImmunizations(c *gin.Context) {
	items, err := h.store.ListImmunizations(c.Request.Context(), c.Param("familyId"), c.Param("childId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) InitImmunizations(c *gin.Context) {
	items, added, err := h.child.InitImmunizationsFromReference(c.Request.Context(), c.Param("familyId"), c.Param("childId"), middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "INIT_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"addedCount": added, "items": items})
}

func (h *APIHandler) CreateImmunization(c *gin.Context) {
	var req domain.ImmunizationRecord
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data imunisasi tidak valid")
		return
	}
	imm, err := h.child.CreateImmunization(c.Request.Context(), c.Param("familyId"), c.Param("childId"), &req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, imm)
}

func (h *APIHandler) UpdateImmunization(c *gin.Context) {
	var req service.UpdateImmunizationInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pembaruan imunisasi tidak valid")
		return
	}
	imm, err := h.child.UpdateImmunization(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("immId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, imm)
}

func (h *APIHandler) DeleteImmunization(c *gin.Context) {
	if err := h.child.DeleteImmunization(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("immId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

// --- Tahap 4: MPASI, Milestone, Kesehatan, Dokumen (Terbatas), Stok & Pengeluaran Anak, Ekspor PDF ---

func (h *APIHandler) requireDocumentAccess(c *gin.Context) bool {
	u := middleware.CurrentUser(c)
	if u == nil || u.PINHash == "" {
		return true
	}
	sess := c.GetHeader("X-Private-Session")
	if !h.private.ValidateSession(sess, u.UID) {
		Fail(c, http.StatusForbidden, "DOCUMENTS_LOCKED", "Masukkan PIN 6 angka untuk membuka dokumen sensitif anak.")
		return false
	}
	return true
}

func (h *APIHandler) ListChildMeals(c *gin.Context) {
	items, err := h.store.ListChildMeals(c.Request.Context(), c.Param("familyId"), c.Param("childId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateChildMeal(c *gin.Context) {
	var req domain.ChildMeal
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data MPASI tidak valid")
		return
	}
	m, err := h.child.CreateMeal(c.Request.Context(), c.Param("familyId"), c.Param("childId"), &req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, m)
}

func (h *APIHandler) DeleteChildMeal(c *gin.Context) {
	if err := h.child.DeleteMeal(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("mealId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ListChildMilestones(c *gin.Context) {
	items, err := h.store.ListChildMilestones(c.Request.Context(), c.Param("familyId"), c.Param("childId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateChildMilestone(c *gin.Context) {
	var req domain.ChildMilestone
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data milestone tidak valid")
		return
	}
	ms, err := h.child.CreateMilestone(c.Request.Context(), c.Param("familyId"), c.Param("childId"), &req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, ms)
}

func (h *APIHandler) PromoteMilestoneToTimeline(c *gin.Context) {
	ms, tl, err := h.child.PromoteMilestoneToTimeline(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("milestoneId"), middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "PROMOTE_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"milestone": ms, "timelineItem": tl})
}

func (h *APIHandler) DeleteChildMilestone(c *gin.Context) {
	if err := h.child.DeleteMilestone(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("milestoneId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ListChildHealthRecords(c *gin.Context) {
	items, err := h.store.ListChildHealthRecords(c.Request.Context(), c.Param("familyId"), c.Param("childId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateChildHealthRecord(c *gin.Context) {
	var req domain.ChildHealthRecord
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data catatan kesehatan tidak valid")
		return
	}
	hr, err := h.child.CreateHealthRecord(c.Request.Context(), c.Param("familyId"), c.Param("childId"), &req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, hr)
}

func (h *APIHandler) DeleteChildHealthRecord(c *gin.Context) {
	if err := h.child.DeleteHealthRecord(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("recordId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) AddEmergencyContact(c *gin.Context) {
	var req domain.ChildEmergencyContact
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data kontak darurat tidak valid")
		return
	}
	ch, err := h.child.AddEmergencyContact(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, ch)
}

func (h *APIHandler) DeleteEmergencyContact(c *gin.Context) {
	ch, err := h.child.DeleteEmergencyContact(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("contactId"), middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "DELETE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) ListChildDocuments(c *gin.Context) {
	if !h.requireDocumentAccess(c) {
		return
	}
	items, err := h.store.ListChildDocuments(c.Request.Context(), c.Param("familyId"), c.Param("childId"), false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateChildDocument(c *gin.Context) {
	if !h.requireDocumentAccess(c) {
		return
	}
	var req domain.ChildDocument
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data dokumen anak tidak valid")
		return
	}
	doc, err := h.child.CreateDocument(c.Request.Context(), c.Param("familyId"), c.Param("childId"), &req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, doc)
}

func (h *APIHandler) DeleteChildDocument(c *gin.Context) {
	if !h.requireDocumentAccess(c) {
		return
	}
	if err := h.child.DeleteDocument(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("docId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) UpsertChildSupply(c *gin.Context) {
	var req domain.ChildSupplyItem
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data stok perlengkapan tidak valid")
		return
	}
	ch, err := h.child.UpsertSupplyItem(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "SAVE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) AdjustChildSupply(c *gin.Context) {
	var req struct {
		Delta    int  `json:"delta"`
		Quantity *int `json:"quantity"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data perubahan stok tidak valid")
		return
	}
	ch, err := h.child.AdjustSupplyQuantity(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("supplyId"), req.Delta, req.Quantity, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) SendSupplyToShopping(c *gin.Context) {
	var req struct {
		Quantity int `json:"quantity"`
	}
	_ = c.ShouldBindJSON(&req)
	item, err := h.child.SendSupplyToShopping(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("supplyId"), req.Quantity, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "SHOPPING_FAILED", err.Error())
		return
	}
	Created(c, item)
}

func (h *APIHandler) DeleteChildSupply(c *gin.Context) {
	ch, err := h.child.DeleteSupplyItem(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("supplyId"), middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "DELETE_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) ListChildExpenses(c *gin.Context) {
	items, err := h.child.ListChildExpenses(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Query("month"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateChildExpense(c *gin.Context) {
	var req service.ChildExpenseInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pengeluaran anak tidak valid")
		return
	}
	tx, err := h.child.CreateChildExpense(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, tx)
}

func (h *APIHandler) ExportChildDoctorPDF(c *gin.Context) {
	data, filename, err := h.child.BuildDoctorSummaryPDF(c.Request.Context(), c.Param("familyId"), c.Param("childId"))
	if err != nil {
		Fail(c, http.StatusNotFound, "EXPORT_FAILED", err.Error())
		return
	}
	c.Header("Content-Disposition", `attachment; filename="`+filename+`"`)
	c.Data(http.StatusOK, "application/pdf", data)
}
