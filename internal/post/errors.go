package post

import (
	"errors"
	"fmt"

	"umineko_city_of_books/internal/daoerr"
)

var (
	ErrNotFound         = fmt.Errorf("post not found: %w", daoerr.ErrNotFound)
	ErrNotAuthor        = errors.New("not the post author")
	ErrNotAuthorised    = errors.New("not authorised")
	ErrEmptyBody        = errors.New("post body cannot be empty")
	ErrRateLimited      = errors.New("you have reached your daily post limit")
	ErrInvalidPoll      = errors.New("poll must have between 2 and 10 options")
	ErrInvalidDuration  = errors.New("invalid poll duration")
	ErrPollExpired      = errors.New("this poll has expired")
	ErrAlreadyVoted     = errors.New("you have already voted on this poll")
	ErrOwnPoll          = errors.New("you cannot vote on your own poll")
	ErrInvalidOption    = errors.New("invalid poll option")
	ErrInvalidShareType = errors.New("invalid shared content type")
)
