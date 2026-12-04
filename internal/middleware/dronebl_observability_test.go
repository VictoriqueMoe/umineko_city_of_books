package middleware

import (
	"testing"

	"github.com/prometheus/client_golang/prometheus/testutil"
	"github.com/stretchr/testify/assert"
)

func TestDroneBLChecks_EveryOutcomeIsCountedFromZero(t *testing.T) {
	// given the four outcomes RequireCleanIP records
	outcomes := 4

	// then each one has a counter before its first request, so that request shows up as a rise
	assert.Equal(t, outcomes, testutil.CollectAndCount(droneblChecks))
}

func TestBlockedClasses_EveryPublishedClassIsCountedFromZero(t *testing.T) {
	// given the classes DroneBL publishes at dronebl.org/classes, less its test class 1
	published := 18

	// then each one has a counter before its first block, so that block shows up as a rise
	assert.Equal(t, published, testutil.CollectAndCount(droneblBlockedClasses))
}
