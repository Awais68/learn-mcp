# Retrieval regression investigation — 2026-12-25

Root cause: `searchKnowledge` selected a hash vector when `EMBEDDINGS=test`, bypassing the injected synonym embedder used to ingest policy documents. Products used the injected embedder throughout. With the environment variable unset, the previous runner used synonyms and the handler did not select hashes; this explains why an implicit/default test run could pass while an explicit test run failed. The live path did not select hashes.

## Measured runs

Every run used policy/product cosine thresholds of **0.50**, recall gate **0.90**, paraphrase gate **0.75**, abstention gate **1**, and maximum foreign results **0**. Only retrieval evals were executed; the full test suite was not run. All eval fixtures used UUID-scoped temporary tenants and were cleaned up. No deployment or commit.

| Run | Actual embedder | Recall@3 | Paraphrases | Abstentions | Leaks | Exit |
| --- | --- | --- | --- | --- | --- | --- |
| Before, `EMBEDDINGS=test npm run eval:retrieval` | Synonym documents/products; hash policy queries | 14/40 | 3/5 | 12/12 | 0 | 1 |
| Before, `EMBEDDINGS=live npm run eval:retrieval` | Workers AI REST `@cf/baai/bge-m3` | 38/40 | 5/5 | 12/12 | 0 | 0 |
| After, `EMBEDDINGS=test npm run eval:retrieval` | Injected `eval/run-eval.ts fakeEmbedding` synonyms throughout | 38/40 | 5/5 | 12/12 | 0 | 0 |
| After, `EMBEDDINGS=live npm run eval:retrieval` | Workers AI REST `@cf/baai/bge-m3` throughout | 38/40 | 5/5 | 12/12 | 0 | 0 |

The commands also set `EVAL_DIAGNOSTICS` to separate output paths. Each live run recorded 143 HTTP 200 responses (including diagnostic queries), with no 429, allowance, authentication, or other API errors. Test runs made no AI API requests. Runtime adapter calls increased from 51 to 139 in test mode after fixing the bypass; live runs used 139 adapter calls plus four direct fixture-product embeddings.

## Git evidence and its limits

- HEAD is `4680b67`. The diff of `src/embeddings.ts` against HEAD showed the newly added `getEmbedder` hash implementation. Removing that addition restores this file to HEAD.
- `src/tools/search-knowledge.ts`, `eval/run-eval.ts`, `db/migrations/0011_policy_documents.sql`, and `evals/` were untracked on arrival. No version of those paths was found in Git history, including reflogs. A precise historical 38/40-to-current diff therefore cannot be claimed. Earlier scores are recorded in `NOTES.md`; fresh runs above supply the reproducible evidence.
- Current `0011` only renames tables, indexes and constraints; it does not change embeddings or data. Both search thresholds were already 0.50. Migration and fixture checksums remained identical throughout this investigation.
- The fix replaces the policy-query environment switch with `embedTexts(ai, [question])`, matching ingestion and product search, and removes the unused hash helper. No synonyms, fixture cases, similarity thresholds or scoring gates were changed.
- The runner now logs mode/thresholds, the adapter actually invoked and HTTP status counts; fails if a handler bypasses the configured adapter; preserves handler error details; rejects invalid modes; and exits nonzero if the test database is unavailable.

## Every scored test miss, before and after

All 24 newly failing cases recovered; no previously passing case became a miss. Scores below are for the expected tenant-scoped source before threshold filtering, not for an unrelated nearest neighbour. Full question text and every raw top-3 score are in the adjacent JSON files. “Absent” means the expected source was not in the tenant-scoped results.

| Question ID | Expected source | Before score | After score | After hit |
| --- | --- | --- | --- | --- |
| n1 | north-commercial | 0.000206 | 1.000000 | yes |
| n2 | north-commercial | -0.022716 | 1.000000 | yes |
| n3 | north-commercial | 0.002151 | 1.000000 | yes |
| n4 | north-fulfillment | 0.035349 | 1.000000 | yes |
| n5 | north-fulfillment | -0.021512 | 1.000000 | yes |
| n6 | north-commercial | 0.020169 | 1.000000 | yes |
| s1 | south-commercial | 0.000206 | 1.000000 | yes |
| s2 | south-commercial | -0.022716 | 1.000000 | yes |
| s3 | south-commercial | 0.002151 | 1.000000 | yes |
| s6 | south-commercial | 0.020169 | 1.000000 | yes |
| search_knowledge-k1 | north-insulated | -0.024311 | 1.000000 | yes |
| search_knowledge-k2 | north-widget | 0.006044 | 1.000000 | yes |
| search_knowledge-k3 | south-insulated | 0.022681 | 1.000000 | yes |
| search_knowledge-k4 | south-spice | -0.042845 | 1.000000 | yes |
| search_knowledge-k5 | north-insulated | 0.010566 | 1.000000 | yes |
| search_knowledge-k6 | north-widget | 0.046267 | 1.000000 | yes |
| search_knowledge-p1 | north-insulated | -0.000628 | 1.000000 | yes |
| search_knowledge-p2 | north-widget | -0.020562 | 1.000000 | yes |
| search_knowledge-p3 | south-insulated | -0.015681 | 1.000000 | yes |
| search_knowledge-p4 | south-spice | -0.050034 | 1.000000 | yes |
| search_knowledge-p5 | north-insulated | 0.039608 | 1.000000 | yes |
| search_knowledge-p6 | north-widget | -0.038475 | 1.000000 | yes |
| search_knowledge-p7 | south-insulated | -0.047577 | 1.000000 | yes |
| search_knowledge-p8 | south-spice | -0.017441 | 1.000000 | yes |
| search_knowledge-x3 | north-widget | Absent | Absent | no |
| search_knowledge-x4 | north-insulated | Absent | Absent | no |

## Remaining live misses: raw similarity table

These two questions run as `eval-south` but expect documents owned by `eval-north`. They lack `kind: foreign`, so the unchanged fixture counts them in the 40 answerable questions. Their expected sources are correctly excluded by tenant scoping; the second question still returns a local similar source. Neither expected source is missing globally. They were not removed or reclassified.

| Question | Expected (excluded by tenant) | Returned local candidate | Cosine | Meets 0.50 |
| --- | --- | --- | --- | --- |
| search_knowledge-x3: Locate Northwind's steel pipe connector. | north-widget | south-insulated | 0.407561 | no |
| search_knowledge-x3: Locate Northwind's steel pipe connector. | north-widget | south-spice | 0.374413 | no |
| search_knowledge-x4: Find the northern dry-ice shipping crate. | north-insulated | south-insulated | 0.617255 | yes |
| search_knowledge-x4: Find the northern dry-ice shipping crate. | north-insulated | south-spice | 0.475490 | no |

## Full-suite command for the learner terminal

Run after all standalone evals finish. The full suite resets its disposable test database, so do not overlap it with an eval. No shell timeout is applied; this does not establish that the previously observed Workers-runtime stall is fixed.

```bash
cd /home/awais/Dev/projects/McP_Hackathon/learn-mcp/step-08-semantic-search-pgvector
EMBEDDINGS=test npm test
```
