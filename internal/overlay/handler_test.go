package overlay

import (
	"errors"
	"net/http/httptest"
	"testing"

	"umineko_city_of_books/internal/repository"
	"umineko_city_of_books/internal/settings"
	"umineko_city_of_books/internal/ws"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func newHandlerApp(t *testing.T) (*fiber.App, *repository.MockOverlayTokenRepository) {
	repo := repository.NewMockOverlayTokenRepository(t)
	svc := NewService(repo, ws.NewHub(), settings.NewMockService(t))
	app := fiber.New()
	app.Get("/api/v1/overlay", svc.Handler())
	return app, repo
}

func TestHandler_MissingToken(t *testing.T) {
	// given
	app, _ := newHandlerApp(t)

	// when
	resp, err := app.Test(httptest.NewRequest("GET", "/api/v1/overlay", nil))

	// then
	require.NoError(t, err)
	assert.Equal(t, fiber.StatusUnauthorized, resp.StatusCode)
}

func TestHandler_InvalidToken(t *testing.T) {
	// given
	app, repo := newHandlerApp(t)
	repo.EXPECT().GetUserByToken(mock.Anything, "bad").Return(uuid.Nil, nil)

	// when
	resp, err := app.Test(httptest.NewRequest("GET", "/api/v1/overlay?token=bad", nil))

	// then
	require.NoError(t, err)
	assert.Equal(t, fiber.StatusUnauthorized, resp.StatusCode)
}

func TestHandler_ValidationError(t *testing.T) {
	// given
	app, repo := newHandlerApp(t)
	repo.EXPECT().GetUserByToken(mock.Anything, "boom").Return(uuid.Nil, errors.New("db down"))

	// when
	resp, err := app.Test(httptest.NewRequest("GET", "/api/v1/overlay?token=boom", nil))

	// then
	require.NoError(t, err)
	assert.Equal(t, fiber.StatusInternalServerError, resp.StatusCode)
}
