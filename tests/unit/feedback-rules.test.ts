import { beforeAll, describe, expect, test } from "bun:test";

import { lowRatingDescription, parseRating, ratingOpensComplaint, ratingShowsReviewLink } from "@/lib/feedback/rules";
import { feedbackKey, feedbackKeyMatches } from "@/lib/feedback/token";

describe("a client's rating of a finished job", () => {
  test("only a whole number from 1 to 5 is a rating", () => {
    expect(["1", "3", "5", " 4 "].map(parseRating)).toEqual([1, 3, 5, 4]);
    expect(["0", "6", "2.5", "", "five", "-1", "11", null, undefined].map(parseRating)).toEqual(Array(9).fill(null));
  });

  test("1 and 2 open a complaint; 3, 4 and 5 do not", () => {
    expect([1, 2, 3, 4, 5].map(ratingOpensComplaint)).toEqual([true, true, false, false, false]);
  });

  test("the public review link is offered after a 4 or 5 only", () => {
    expect([1, 2, 3, 4, 5].map(ratingShowsReviewLink)).toEqual([false, false, false, true, true]);
  });

  test("the complaint carries what the client wrote, or says nothing was written", () => {
    expect(lowRatingDescription(2, "  Screen still flickers ")).toBe("Rated 2 out of 5 after delivery: Screen still flickers");
    expect(lowRatingDescription(1, "   ")).toBe("Rated 1 out of 5 after delivery. No comment was left.");
  });
});

describe("the key in a feedback link", () => {
  beforeAll(() => {
    process.env.BETTER_AUTH_SECRET = "unit-test-secret-unit-test-secret";
  });

  test("the right key for the record is accepted", () => {
    expect(feedbackKeyMatches("job-rating", "job_1", feedbackKey("job-rating", "job_1"))).toBe(true);
  });

  test("a key for another record, another kind of link, or no key is refused", () => {
    const key = feedbackKey("job-rating", "job_1");
    expect(feedbackKeyMatches("job-rating", "job_2", key)).toBe(false);
    expect(feedbackKeyMatches("complaint-outcome", "job_1", key)).toBe(false);
    expect(feedbackKeyMatches("job-rating", "job_1", "")).toBe(false);
    expect(feedbackKeyMatches("job-rating", "job_1", null)).toBe(false);
    expect(feedbackKeyMatches("job-rating", "job_1", key.slice(0, -1) + (key.endsWith("A") ? "B" : "A"))).toBe(false);
  });

  test("the key changes with the server's secret", () => {
    const before = feedbackKey("job-rating", "job_1");
    process.env.BETTER_AUTH_SECRET = "another-secret-another-secret-00";
    expect(feedbackKey("job-rating", "job_1")).not.toBe(before);
    process.env.BETTER_AUTH_SECRET = "unit-test-secret-unit-test-secret";
  });
});
