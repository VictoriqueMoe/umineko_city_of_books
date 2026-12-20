package model

import (
	"time"

	"umineko_city_of_books/internal/dto"
	"umineko_city_of_books/internal/role"

	"github.com/google/uuid"
)

type (
	PostRow struct {
		ID                uuid.UUID
		UserID            uuid.UUID
		Corner            string
		Body              string
		CreatedAt         string
		UpdatedAt         *string
		AuthorUsername    string
		AuthorDisplayName string
		AuthorAvatarURL   string
		AuthorRole        string
		LikeCount         int
		CommentCount      int
		UserLiked         bool
		ViewCount         int
		ResolvedStatus    string
		SharedContentID   *string
		SharedContentType *string
	}

	PollRow struct {
		ID              string
		PostID          string
		DurationSeconds int
		ExpiresAt       string
	}

	PollOptionRow struct {
		ID        int
		PollID    string
		Label     string
		SortOrder int
		VoteCount int
	}

	SharedContentRef struct {
		ID   string
		Type string
	}
)

func (r *PostRow) ToResponse(media []PostMediaRow) dto.PostResponse {
	return dto.PostResponse{
		ID: r.ID,
		Author: dto.UserResponse{
			ID:          r.UserID,
			Username:    r.AuthorUsername,
			DisplayName: r.AuthorDisplayName,
			AvatarURL:   r.AuthorAvatarURL,
			Role:        role.Role(r.AuthorRole),
		},
		Body:           r.Body,
		Media:          MediaRowsToResponse(media),
		LikeCount:      r.LikeCount,
		CommentCount:   r.CommentCount,
		ViewCount:      r.ViewCount,
		UserLiked:      r.UserLiked,
		ResolvedStatus: r.ResolvedStatus,
		CreatedAt:      r.CreatedAt,
		UpdatedAt:      r.UpdatedAt,
	}
}

func (p *PollRow) ToResponse(options []PollOptionRow, votedOption *int, ownPoll bool) *dto.PollResponse {
	expired := time.Now().UTC().After(ParseTime(p.ExpiresAt))
	showResults := votedOption != nil || expired || ownPoll

	totalVotes := 0
	for _, o := range options {
		totalVotes += o.VoteCount
	}

	dtoOptions := make([]dto.PollOptionResponse, len(options))
	for i, o := range options {
		opt := dto.PollOptionResponse{
			ID:    o.ID,
			Label: o.Label,
		}
		if showResults && totalVotes > 0 {
			opt.VoteCount = o.VoteCount
			opt.Percent = float64(o.VoteCount) / float64(totalVotes) * 100
		}
		dtoOptions[i] = opt
	}

	return &dto.PollResponse{
		ID:              p.ID,
		Options:         dtoOptions,
		TotalVotes:      totalVotes,
		UserVotedOption: votedOption,
		Expired:         expired,
		ExpiresAt:       p.ExpiresAt,
		DurationSeconds: p.DurationSeconds,
	}
}
