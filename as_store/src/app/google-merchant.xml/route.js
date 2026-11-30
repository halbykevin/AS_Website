// https://store.as.com.lb/google-merchant.xml — moved to the store API:
// https://store-api.as.com.lb/api/google-merchant.xml (as_store/server/src/app.js).
//
// It used to be built here, and stopped working once the catalogue passed
// ~11,000 products (November 2026): the feed grew to ~15 MB, a Vercel Function
// may answer with at most 4.5 MB, so every hourly rebuild failed and Vercel
// kept serving the last copy that fitted — Google never saw the new products
// and kept old prices for the rest. The API has no such limit and builds it
// from the same lib/merchantFeed.js, so nothing about the feed's contents
// changed with the move.
//
// Merchant Center's data source should point at the API address directly;
// this permanent redirect only catches a fetch that still uses the old one.

const API = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8081').replace(/\/$/, '')

export function GET() {
  return Response.redirect(`${API}/api/google-merchant.xml`, 308)
}
