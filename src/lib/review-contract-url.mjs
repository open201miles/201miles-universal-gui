// Pull requests that may be bound by a `bach.worker-github-review-contract.v1` contract.
// The BACH repository moves from ellmos-ai/bach to open201miles/mile200 (the same pair the BACH side accepts in
// hub/_services/repo_names.py): exactly these two repositories are valid before and after the move, no other
// organisation or repository is. Scheme, host and pull number stay as strict as before.
export const REVIEW_PULL_URL = /^https:\/\/github\.com\/(?:ellmos-ai\/bach|open201miles\/mile200)\/pull\/[1-9]\d*$/;

export function isReviewPullUrl(value) {
  return typeof value === 'string' && REVIEW_PULL_URL.test(value);
}
