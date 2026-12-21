package media

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"umineko_city_of_books/internal/httpclient"
	"umineko_city_of_books/internal/logger"

	"golang.org/x/net/html"
)

const (
	EmbedTypeLink    = "link"
	EmbedTypeYouTube = "youtube"
	EmbedTypeImage   = "image"
	EmbedTypeVideo   = "video"

	previewBodyLimit = 256 * 1024
	previewUserAgent = "UminekoCityOfBooks/1.0 (link preview)"
	vxTwitterAPIURL  = "https://api.vxtwitter.com/"
	xSiteName        = "X"
)

type (
	Embed struct {
		URL       string
		Type      string
		Title     string
		Desc      string
		Image     string
		SiteName  string
		VideoID   string
		SortOrder int
	}

	vxTwitterPost struct {
		Text           string               `json:"text"`
		UserName       string               `json:"user_name"`
		UserScreenName string               `json:"user_screen_name"`
		Media          []vxTwitterPostMedia `json:"media_extended"`
	}

	vxTwitterPostMedia struct {
		ThumbnailURL string `json:"thumbnail_url"`
	}
)

var (
	urlRegex   = regexp.MustCompile(`https?://[^\s<>"]+`)
	ytRegex    = regexp.MustCompile(`^https?://(?:[a-z0-9-]+\.)*(?:youtube\.com/(?:watch\?v=|embed/|shorts/)|youtu\.be/)([a-zA-Z0-9_-]{11})`)
	xPostRegex = regexp.MustCompile(`^https?://(?:(?:www|mobile)\.)?(?:x|twitter)\.com/([A-Za-z0-9_]+/status/[0-9]+)`)

	previewClient = httpclient.New(5*time.Second, httpclient.WithPublicAddressesOnly(), httpclient.WithMaxRedirects(2))
)

func ExtractURLs(body string) []string {
	return urlRegex.FindAllString(body, -1)
}

func ParseEmbed(ctx context.Context, rawURL string) *Embed {
	if vid := extractYouTubeID(rawURL); vid != "" {
		return &Embed{
			URL:     rawURL,
			Type:    EmbedTypeYouTube,
			VideoID: vid,
		}
	}

	if matches := xPostRegex.FindStringSubmatch(rawURL); len(matches) == 2 {
		return fetchXPost(ctx, rawURL, matches[1])
	}

	return fetchPreview(ctx, rawURL)
}

func fetchXPost(ctx context.Context, rawURL, postPath string) *Embed {
	var post vxTwitterPost
	err := previewClient.JSON(ctx, httpclient.Request{
		Method: http.MethodGet,
		URL:    vxTwitterAPIURL + postPath,
		Header: http.Header{"User-Agent": {previewUserAgent}},
	}, &post)
	if err != nil {
		logger.Ctx(ctx).Warn().Err(err).Str("url", rawURL).Msg("X post preview could not be fetched from vxTwitter, showing no card")

		return nil
	}

	return xPostEmbed(rawURL, post)
}

func xPostEmbed(rawURL string, post vxTwitterPost) *Embed {
	if post.UserName == "" && post.Text == "" {
		return nil
	}

	title := post.UserName
	if post.UserScreenName != "" {
		title = fmt.Sprintf("%s (@%s)", post.UserName, post.UserScreenName)
	}

	var image string
	if len(post.Media) > 0 {
		image = post.Media[0].ThumbnailURL
	}

	return &Embed{
		URL:      rawURL,
		Type:     EmbedTypeLink,
		Title:    title,
		Desc:     post.Text,
		Image:    image,
		SiteName: xSiteName,
	}
}

func extractYouTubeID(rawURL string) string {
	matches := ytRegex.FindStringSubmatch(rawURL)
	if len(matches) < 2 {
		return ""
	}
	return matches[1]
}

func fetchPreview(ctx context.Context, rawURL string) *Embed {
	parsed, err := url.Parse(rawURL)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return nil
	}

	resp, err := previewClient.Do(ctx, httpclient.Request{
		Method: http.MethodGet,
		URL:    rawURL,
		Header: http.Header{"User-Agent": {previewUserAgent}},
	})
	if err != nil {
		return nil
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil
	}

	ct := strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Type")))

	switch {
	case strings.Contains(ct, "text/html"):
		og, err := parseOGFromHTML(io.LimitReader(resp.Body, previewBodyLimit))
		if err != nil {
			logger.Ctx(ctx).Warn().Err(err).Str("url", rawURL).Msg("link preview page could not be read in full, showing no card")

			return nil
		}

		return linkEmbed(rawURL, og)
	case strings.HasPrefix(ct, "image/"):
		return &Embed{URL: rawURL, Type: EmbedTypeImage, Image: rawURL}
	case strings.HasPrefix(ct, "video/"):
		return &Embed{URL: rawURL, Type: EmbedTypeVideo}
	}

	return nil
}

func linkEmbed(rawURL string, og map[string]string) *Embed {
	title, desc, image := og["og:title"], og["og:description"], og["og:image"]
	if title == "" && desc == "" && image == "" {
		return nil
	}

	return &Embed{
		URL:      rawURL,
		Type:     EmbedTypeLink,
		Title:    title,
		Desc:     desc,
		Image:    image,
		SiteName: og["og:site_name"],
	}
}

func parseOGFromHTML(r io.Reader) (map[string]string, error) {
	tokenizer := html.NewTokenizer(r)
	tags := make(map[string]string)

	for {
		tt := tokenizer.Next()
		if tt == html.ErrorToken {
			if err := tokenizer.Err(); !errors.Is(err, io.EOF) {
				return nil, fmt.Errorf("read preview page: %w", err)
			}

			return tags, nil
		}
		if tt != html.StartTagToken && tt != html.SelfClosingTagToken {
			continue
		}

		t := tokenizer.Token()
		if t.Data != "meta" {
			continue
		}

		var property, content string
		for _, attr := range t.Attr {
			switch attr.Key {
			case "property", "name":
				property = attr.Val
			case "content":
				content = attr.Val
			}
		}

		if strings.HasPrefix(property, "og:") && content != "" {
			if _, exists := tags[property]; !exists {
				tags[property] = content
			}
		}
	}
}
