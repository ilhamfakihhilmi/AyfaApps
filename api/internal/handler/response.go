package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func OK(c *gin.Context, data any) {
	c.JSON(http.StatusOK, gin.H{
		"data":  data,
		"error": nil,
	})
}

func Created(c *gin.Context, data any) {
	c.JSON(http.StatusCreated, gin.H{
		"data":  data,
		"error": nil,
	})
}

func Fail(c *gin.Context, status int, code, message string) {
	c.JSON(status, gin.H{
		"data": nil,
		"error": gin.H{
			"code":    code,
			"message": message,
		},
	})
}
