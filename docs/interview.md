# Kentälle · Engineering walkthrough

“Where can we play tennis tomorrow evening?” Getting an answer usually means opening several booking calendars, setting the date on each one, and comparing what is left. Kentälle lets players make that comparison in one search.

## A five-minute tour

### Comparing two booking links

Choose **Huomenna** (tomorrow) and **Kaikki** (all durations) in the two-venue search. At Laajasalo, a play.fi link carries the court, start time, and duration into the booking service. At Targa, Cintoia opens the club calendar with the tennis category requested. The card tells the player which details to select again. [Open the two-venue search](https://uusimaa-tennis.vercel.app/?venueIds=laajasalo%2Ctarga&duration=0)

### From a court ID to an offer

For a Targa search, the browser requests Targa’s availability for the selected day. The server validates the date and venue, reads the public booking window, and looks up the day’s published feed. The adapter joins the court ID to a name and category, converts Helsinki wall time to a UTC instant, and attaches the price for that specific duration when supplied. All three adapters return the same slot shape, so the finder can filter and sort locally as other venues finish loading. [Domain types](../lib/domain.ts) · [Cintoia adapter](../lib/providers/cintoia.ts) · [React finder](../app/ui/court-finder.tsx)

### When five venues lost their court directory

Cintoia sometimes returned HTTP 200 with an empty court directory while its daily feed still contained bookable times. The directory ties IDs to courts, sports, and clubs. Two venues even share one provider account. Displaying every ID as a tennis court could send someone to the wrong venue or show a ball-machine rental as an opening.

The adapter now uses a verified directory for that account when the metadata response is empty. Only the daily feed can supply a time or a price. If a new court ID appears, the finder keeps the offers it can identify and marks the venue partial. A missing daily feed produces an unavailable status. The regression tests exercise both an empty directory and a new court appearing before cached metadata refreshes. [Verified court IDs](../lib/providers/cintoia-courts.ts) · [Provider tests](../tests/providers.test.ts)

### Where the cache stops helping

Two simultaneous searches for the same venue and date can share one in-flight request on a server instance. The result stays cached for 30 seconds, and each adapter limits concurrent work. Separate Vercel instances can still call the same provider independently. Before introducing a shared cache, I would measure duplicate provider calls, throttling, and response time by venue. [Cache and concurrency limits](../lib/cache.ts) · [Venue aggregation](../lib/availability.ts)

## Testing the edges

**How do you test inventory that changes while the tests run?** Parser tests replay sanitized provider responses. Playwright freezes the browser clock and exercises the finder with known inventory and failures. A separate live check queries the deployed API for the last bookable day each venue reports and for the day after it. [Fixtures](../tests/fixtures/README.md) · [Browser tests](../tests/e2e/finder.spec.ts) · [Live API check](../scripts/verify-production-api.mjs)

**What happens when a player switches dates before the old search finishes?** The finder cancels the old requests and checks which request still owns each result before updating the screen. One browser test deliberately releases the old response after the new date has loaded and checks that the new result stays visible. [Date-switch regression](../tests/e2e/finder.spec.ts)

## Project highlights

- Built and deployed a Next.js and TypeScript court finder that brings nine Finnish tennis venues into one search across three booking systems.
- Integrated JSON feeds and HTML calendars into a typed availability API that preserves each provider’s booking window, published prices, and supported booking links.
- Kept live offers visible across five Cintoia venues during intermittent court-directory failures by matching offers to verified court IDs. Added regression tests for missing metadata and newly published courts.
