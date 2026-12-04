package middleware

import (
	"strconv"

	"github.com/prometheus/client_golang/prometheus"
)

var (
	droneblChecks = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "dronebl_checks_total",
			Help: "DroneBL verdicts served to requests, by outcome.",
		},
		[]string{"outcome"},
	)
	droneblBlockedClasses = prometheus.NewCounterVec(
		prometheus.CounterOpts{
			Name: "dronebl_blocked_classes_total",
			Help: "DroneBL listing classes seen on blocked requests.",
		},
		[]string{"class"},
	)
)

func init() {
	prometheus.MustRegister(droneblChecks, droneblBlockedClasses)

	for _, outcome := range []string{"clean", "member", "login_escape", "blocked"} {
		droneblChecks.WithLabelValues(outcome)
	}

	for _, class := range []int{2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 255} {
		droneblBlockedClasses.WithLabelValues(strconv.Itoa(class))
	}
}

func recordBlockedClasses(classes []int) {
	for _, class := range classes {
		droneblBlockedClasses.WithLabelValues(strconv.Itoa(class)).Inc()
	}
}
