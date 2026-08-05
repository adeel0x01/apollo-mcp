#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';

const SOURCE_URL = 'https://docs.apollo.io/openapi/apollo-rest-api.json';
const fixturePath = resolve('tests/fixtures/apollo-openapi-operations.json');
const coveragePath = resolve('coverage/apollo-public-operations.json');
const methods = new Set(['get', 'post', 'put', 'patch', 'delete']);

const baselineMappings = new Map(
  [
    ['POST /mixed_people/api_search', ['search_people']],
    ['POST /people/match', ['enrich_person']],
    ['POST /people/bulk_match', ['bulk_enrich_people']],
    ['POST /mixed_companies/search', ['search_organizations']],
    ['GET /organizations/enrich', ['enrich_organization']],
    ['GET /organizations/{id}', ['get_organization']],
    ['GET /organizations/{organization_id}/job_postings', ['get_organization_job_postings']],
    ['POST /contacts/search', ['search_contacts']],
    ['GET /contacts/{contact_id}', ['get_contact', 'append_contact_labels']],
    ['POST /contacts', ['create_contact']],
    ['PATCH /contacts/{contact_id}', ['update_contact', 'append_contact_labels']],
    ['POST /contacts/bulk_create', ['bulk_create_contacts']],
    ['GET /contact_stages', ['list_contact_stages']],
    ['POST /accounts/search', ['search_accounts']],
    ['GET /accounts/{id}', ['get_account']],
    ['POST /accounts', ['create_account']],
    ['PATCH /accounts/{account_id}', ['update_account']],
    ['POST /accounts/bulk_create', ['bulk_create_accounts']],
    ['GET /account_stages', ['list_account_stages']],
    ['POST /emailer_campaigns/search', ['search_sequences']],
    ['POST /emailer_campaigns/{sequence_id}/add_contact_ids', ['add_contacts_to_sequence']],
    ['POST /emailer_campaigns/{id}/update_contact_status', ['update_contact_sequence_status']],
    ['GET /emailer_campaigns/{id}/email_stats', ['get_sequence_email_stats']],
    ['POST /emailer_campaigns/{sequence_id}/approve', ['activate_sequence']],
    ['POST /emailer_campaigns/{sequence_id}/abort', ['deactivate_sequence']],
    ['GET /opportunities/search', ['list_deals']],
    ['GET /opportunities/{opportunity_id}', ['get_deal']],
    ['POST /opportunities', ['create_deal']],
    ['PATCH /opportunities/{opportunity_id}', ['update_deal']],
    ['GET /opportunity_stages', ['list_deal_stages']],
    ['POST /tasks/search', ['search_tasks']],
    ['POST /tasks/bulk_create', ['create_tasks']],
    ['GET /users/search', ['get_users']],
    ['GET /email_accounts', ['get_email_accounts']],
    ['POST /usage_stats/api_usage_stats', ['get_api_usage']],
    ['GET /fields', ['get_custom_fields']],
    ['GET /labels', ['list_labels']],
  ],
);

function normalizePath(path) {
  return path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
}

function operationKey(method, path) {
  return `${method.toUpperCase()} ${normalizePath(path)}`;
}

function normalizeDocument(document, source) {
  const operations = [];
  for (const [path, pathItem] of Object.entries(document.paths ?? {})) {
    if (!pathItem || typeof pathItem !== 'object') continue;
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!methods.has(method) || !operation || typeof operation !== 'object') continue;
      const tags = Array.isArray(operation.tags) ? operation.tags : [];
      operations.push({
        operationKey: operationKey(method, path),
        operationId: typeof operation.operationId === 'string' ? operation.operationId : null,
        method: method.toUpperCase(),
        path: normalizePath(path),
        domain: typeof tags[0] === 'string' ? tags[0].trim().toLowerCase().replace(/\s+/g, '_') : 'other',
        summary: typeof operation.summary === 'string' ? operation.summary.slice(0, 500) : '',
        deprecated: operation.deprecated === true,
      });
    }
  }
  operations.sort((a, b) => a.operationKey.localeCompare(b.operationKey));
  return { source, operations };
}

function buildCoverage(snapshot) {
  return {
    source: snapshot.source,
    operations: snapshot.operations.map((operation) => {
      const capabilityIds = baselineMappings.get(operation.operationKey) ?? [];
      return {
        ...operation,
        status: capabilityIds.length > 0 ? 'available' : 'deferred',
        capabilityIds,
        reason:
          capabilityIds.length > 0
            ? null
            : 'Documented by Apollo but deferred to a later capability-expansion feature.',
      };
    }),
  };
}

function assertCoverage(snapshot, coverage) {
  const snapshotKeys = new Set(snapshot.operations.map((operation) => operation.operationKey));
  const coverageKeys = new Set();
  const errors = [];

  if (coverage.source.sha256 !== snapshot.source.sha256) {
    errors.push('Coverage source SHA-256 does not match the pinned operation fixture.');
  }
  for (const operation of coverage.operations ?? []) {
    if (coverageKeys.has(operation.operationKey)) errors.push(`Duplicate coverage key: ${operation.operationKey}`);
    coverageKeys.add(operation.operationKey);
    if (!snapshotKeys.has(operation.operationKey)) errors.push(`Coverage operation is absent from snapshot: ${operation.operationKey}`);
    if (operation.status === 'available' && (!Array.isArray(operation.capabilityIds) || operation.capabilityIds.length === 0)) {
      errors.push(`Available operation has no capabilities: ${operation.operationKey}`);
    }
    if (operation.status !== 'available' && !operation.reason) {
      errors.push(`Non-available operation has no reason: ${operation.operationKey}`);
    }
  }
  for (const key of snapshotKeys) {
    if (!coverageKeys.has(key)) errors.push(`Snapshot operation is missing from coverage: ${key}`);
  }
  if (errors.length > 0) throw new Error(errors.join('\n'));
}

async function validate() {
  const snapshot = JSON.parse(await readFile(fixturePath, 'utf8'));
  const coverage = JSON.parse(await readFile(coveragePath, 'utf8'));
  assertCoverage(snapshot, coverage);
  process.stdout.write(`Validated ${coverage.operations.length} Apollo public operations.\n`);
}

async function refresh() {
  const response = await fetch(SOURCE_URL, {
    headers: { accept: 'application/json', 'user-agent': 'apollo-mcp-coverage-refresh' },
  });
  if (!response.ok) throw new Error(`OpenAPI download failed with HTTP ${response.status}.`);
  const raw = Buffer.from(await response.arrayBuffer());
  const document = JSON.parse(raw.toString('utf8'));
  const source = {
    url: SOURCE_URL,
    capturedAt: new Date().toISOString(),
    sha256: createHash('sha256').update(raw).digest('hex'),
  };
  const snapshot = normalizeDocument(document, source);
  const coverage = buildCoverage(snapshot);
  await Promise.all([
    mkdir(resolve('tests/fixtures'), { recursive: true }),
    mkdir(resolve('coverage'), { recursive: true }),
  ]);
  await writeFile(fixturePath, `${JSON.stringify(snapshot, null, 2)}\n`);
  await writeFile(coveragePath, `${JSON.stringify(coverage, null, 2)}\n`);
  process.stdout.write(`Recorded ${snapshot.operations.length} Apollo public operations.\n`);
}

const command = process.argv[2] ?? 'refresh';
if (command === 'validate') await validate();
else if (command === 'refresh') await refresh();
else throw new Error(`Unknown command '${command}'. Expected 'refresh' or 'validate'.`);
