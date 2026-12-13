import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable, PassThrough } from 'node:stream';
import http from 'node:http';
import { app } from '../src/index.js';
import { initDb, closeDb } from '../src/db/index.js';
import { resetCustomRunRateLimits } from '../src/routes/custom-problems.js';
import { resetLoginRateLimits } from '../src/middleware/auth.js';

interface ResponseData<T = any> {
  status: number;
  headers: http.OutgoingHttpHeaders;
  body: string;
  json: () => Promise<T>;
  text: () => Promise<string>;
}

class TestClient {
  public cookies: Map<string, string> = new Map();

  async request<T = any>(
    path: string,
    options: {
      method?: string;
      headers?: Record<string, string>;
      body?: string | object;
    } = {}
  ): Promise<ResponseData<T>> {
    const method = options.method?.toUpperCase() || 'GET';
    const reqHeaders: Record<string, string> = {
      host: 'localhost',
      'user-agent': 'TestAgent/1.0',
      ...(options.headers || {}),
    };

    if (this.cookies.size > 0) {
      const cookieHeader = Array.from(this.cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      reqHeaders['cookie'] = cookieHeader;
    }

    let bodyBuffer: Buffer = Buffer.alloc(0);
    if (options.body) {
      if (typeof options.body === 'string') {
        bodyBuffer = Buffer.from(options.body);
        if (!reqHeaders['content-type']) {
          reqHeaders['content-type'] = 'application/json';
        }
      } else {
        bodyBuffer = Buffer.from(JSON.stringify(options.body));
        reqHeaders['content-type'] = 'application/json';
      }
      reqHeaders['content-length'] = bodyBuffer.length.toString();
    }

    const stream = Readable.from(bodyBuffer.length > 0 ? [bodyBuffer] : []);
    const req = Object.assign(stream, {
      method,
      url: path,
      headers: reqHeaders,
      socket: { remoteAddress: '127.0.0.1' },
      connection: { remoteAddress: '127.0.0.1' },
    });

    const socket = new PassThrough();
    const res = new http.ServerResponse(req as any);
    res.assignSocket(socket as any);

    return new Promise<ResponseData<T>>((resolve, reject) => {
      let rawOutput = '';
      socket.on('data', (chunk) => {
        rawOutput += chunk.toString();
      });

      res.on('finish', () => {
        const setCookie = res.getHeader('set-cookie');
        if (setCookie) {
          const cookieList = Array.isArray(setCookie) ? setCookie : [String(setCookie)];
          for (const c of cookieList) {
            const firstPart = c.split(';')[0];
            const eqIdx = firstPart.indexOf('=');
            if (eqIdx !== -1) {
              const name = firstPart.slice(0, eqIdx).trim();
              const val = firstPart.slice(eqIdx + 1).trim();
              if (c.includes('Max-Age=0') || !val) {
                this.cookies.delete(name);
              } else {
                this.cookies.set(name, val);
              }
            }
          }
        }

        let body = '';
        const bodyIdx = rawOutput.indexOf('\r\n\r\n');
        if (bodyIdx !== -1) {
          body = rawOutput.slice(bodyIdx + 4);
        } else {
          body = rawOutput;
        }

        resolve({
          status: res.statusCode,
          headers: res.getHeaders(),
          body,
          json: async () => (body ? JSON.parse(body) : ({} as T)),
          text: async () => body,
        });
      });

      res.on('error', reject);
      socket.on('error', reject);

      app.handle(req as any, res as any);
    });
  }
}

let cachedAdminClient: TestClient | null = null;

async function createAdminClient(): Promise<TestClient> {
  if (cachedAdminClient) {
    return cachedAdminClient;
  }
  const client = new TestClient();
  const loginRes = await client.request('/api/admin/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin123' },
  });
  expect(loginRes.status).toBe(200);
  cachedAdminClient = client;
  return client;
}

const SAMPLE_HARNESS = `
import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) {
        Solution sol = new Solution();
        int res = sol.multiply(3, 4);
        boolean passed = res == 12;
        System.out.println("---TEST_RESULT_START---");
        System.out.println("{\\"testIndex\\":0,\\"passed\\":" + passed + ",\\"input\\":\\"3, 4\\",\\"expected\\":\\"12\\",\\"actual\\":\\"" + res + "\\"}");
        System.out.println("---TEST_RESULT_END---");
        System.out.println("---SUMMARY_START---");
        System.out.println("{\\"passedCount\\":" + (passed ? 1 : 0) + ",\\"totalCount\\":1,\\"allPassed\\":" + passed + "}");
        System.out.println("---SUMMARY_END---");
    }
}
`;

const SAMPLE_SOLUTION = `
class Solution {
    public int multiply(int a, int b) {
        return a * b;
    }
}
`;

beforeAll(() => {
  initDb();
  resetCustomRunRateLimits();
  resetLoginRateLimits();
  cachedAdminClient = null;
});

afterAll(() => {
  closeDb();
});

describe('Admin Problem Management & Anonymous Custom Problem Mode', () => {
  let createdProblemId: number;
  let promotedProblemId: number;
  const draftSlug = `draft-multiply-${Date.now()}`;
  let visitorAClient: TestClient;
  let visitorBClient: TestClient;
  let customProblemId: string;

  it('1. Draft problem is hidden from public GET /api/problems but visible in GET /api/admin/problems', async () => {
    const admin = await createAdminClient();

    // Admin creates draft problem with is_published = 0
    const createRes = await admin.request('/api/admin/problems', {
      method: 'POST',
      body: {
        title: 'Draft Multiply Problem',
        slug: draftSlug,
        difficulty: 'Easy',
        description_md: 'Multiply two numbers together.',
        starter_code: SAMPLE_SOLUTION,
        test_harness_code: SAMPLE_HARNESS,
        is_published: 0,
        test_cases: [
          {
            input_display: '3, 4',
            input_payload: '3 4',
            expected_output: '12',
            is_hidden: 0,
            sort_order: 1,
          },
        ],
      },
    });

    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.success).toBe(true);
    expect(created.id).toBeDefined();
    createdProblemId = created.id;

    // Admin GET /api/admin/problems sees draft
    const adminListRes = await admin.request('/api/admin/problems');
    expect(adminListRes.status).toBe(200);
    const adminProblems = await adminListRes.json();
    const foundInAdmin = adminProblems.find((p: any) => p.slug === draftSlug);
    expect(foundInAdmin).toBeDefined();
    expect(foundInAdmin.is_published).toBe(0);

    // Public visitor client
    const publicClient = new TestClient();
    const publicListRes = await publicClient.request('/api/problems');
    expect(publicListRes.status).toBe(200);
    const publicProblems = await publicListRes.json();
    const foundInPublic = publicProblems.find((p: any) => p.slug === draftSlug);
    expect(foundInPublic).toBeUndefined();

    // Public GET /api/problems/:slug returns 404
    const detailRes = await publicClient.request(`/api/problems/${draftSlug}`);
    expect(detailRes.status).toBe(404);

    // Public POST /api/problems/:slug/run returns 404
    const runRes = await publicClient.request(`/api/problems/${draftSlug}/run`, {
      method: 'POST',
      body: { code: SAMPLE_SOLUTION },
    });
    expect(runRes.status).toBe(404);
  });

  it('2. Admin dry-runs, updates, publishes problem, and anonymous visitor can then access it', async () => {
    const admin = await createAdminClient();

    // Admin dry-runs code against test harness
    const dryRunRes = await admin.request('/api/admin/problems/dry-run', {
      method: 'POST',
      body: {
        solution_code: SAMPLE_SOLUTION,
        test_harness_code: SAMPLE_HARNESS,
      },
    });

    expect(dryRunRes.status).toBe(200);
    const dryRunData = await dryRunRes.json();
    expect(dryRunData.verdict).toBe('ACCEPTED');
    expect(dryRunData.passedCount).toBe(1);
    expect(dryRunData.totalCount).toBe(1);

    // Admin updates and publishes problem (is_published = 1)
    const updateRes = await admin.request(`/api/admin/problems/${createdProblemId}`, {
      method: 'PUT',
      body: {
        title: 'Multiply Problem Published',
        slug: draftSlug,
        difficulty: 'Easy',
        description_md: 'Multiply two numbers together in Java.',
        starter_code: SAMPLE_SOLUTION,
        test_harness_code: SAMPLE_HARNESS,
        is_published: 1,
        test_cases: [
          {
            input_display: '3, 4',
            input_payload: '3 4',
            expected_output: '12',
            is_hidden: 0,
            sort_order: 1,
          },
        ],
      },
    });
    expect(updateRes.status).toBe(200);
    const updateData = await updateRes.json();
    expect(updateData.success).toBe(true);

    // Anonymous visitor now accesses public endpoints
    const publicClient = new TestClient();
    const publicListRes = await publicClient.request('/api/problems');
    const publicProblems = await publicListRes.json();
    const foundPublished = publicProblems.find((p: any) => p.slug === draftSlug);
    expect(foundPublished).toBeDefined();

    // Visitor views problem details
    const detailRes = await publicClient.request(`/api/problems/${draftSlug}`);
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.title).toBe('Multiply Problem Published');
    expect(detail.sampleCases.length).toBe(1);

    // Visitor runs code against published problem
    const runRes = await publicClient.request(`/api/problems/${draftSlug}/run`, {
      method: 'POST',
      body: { code: SAMPLE_SOLUTION },
    });
    expect(runRes.status).toBe(200);
    const runData = await runRes.json();
    expect(runData.verdict).toBe('ACCEPTED');
  });

  it('3. Anonymous visitor creates custom problem, auto-saves, and runs standalone Java code', async () => {
    visitorAClient = new TestClient();

    // First request assigns visitor_id cookie
    await visitorAClient.request('/api/problems');
    const visitorCookie = visitorAClient.cookies.get('visitor_id');
    expect(visitorCookie).toBeDefined();

    const initialCode = `
import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (sc.hasNextInt()) {
            int x = sc.nextInt();
            System.out.println(x * 3);
        }
    }
}
`;

    // Create custom problem
    const createRes = await visitorAClient.request('/api/custom-problems', {
      method: 'POST',
      body: {
        title: 'Triple A Number',
        problem_statement: 'Read an integer from standard input and print its triple.',
        code: initialCode,
        custom_test_cases: [
          { stdin: '4\n', expected_output: '12' },
          { stdin: '7\n', expected_output: '21' },
        ],
      },
    });

    expect(createRes.status).toBe(201);
    const createdData = await createRes.json();
    expect(createdData.id).toBeDefined();
    customProblemId = createdData.id;

    // List custom problems for Visitor A
    const listRes = await visitorAClient.request('/api/custom-problems');
    expect(listRes.status).toBe(200);
    const problems = await listRes.json();
    expect(problems.length).toBeGreaterThanOrEqual(1);
    const myProblem = problems.find((p: any) => p.id === customProblemId);
    expect(myProblem).toBeDefined();
    expect(myProblem.title).toBe('Triple A Number');
    expect(myProblem.custom_test_cases.length).toBe(2);

    // Auto-save updates via PUT
    const updatedCode = `
import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        while (sc.hasNextInt()) {
            int val = sc.nextInt();
            System.out.println(val * 3);
        }
    }
}
`;
    const putRes = await visitorAClient.request(`/api/custom-problems/${customProblemId}`, {
      method: 'PUT',
      body: {
        title: 'Triple An Integer Updated',
        problem_statement: 'Read integers from standard input and print each multiplied by 3.',
        code: updatedCode,
        custom_test_cases: [
          { stdin: '5\n', expected_output: '15' },
          { stdin: '10\n', expected_output: '30' },
        ],
      },
    });
    expect(putRes.status).toBe(200);

    // Run standalone Java code
    const runRes = await visitorAClient.request(`/api/custom-problems/${customProblemId}/run`, {
      method: 'POST',
      body: {},
    });
    expect(runRes.status).toBe(200);
    const runResult = await runRes.json();
    expect(runResult.verdict).toBe('PASSED');
    expect(runResult.passedCount).toBe(2);
    expect(runResult.totalCount).toBe(2);
    expect(runResult.results.length).toBe(2);

    // Verify detail endpoint reflects run
    const detailRes = await visitorAClient.request(`/api/custom-problems/${customProblemId}`);
    expect(detailRes.status).toBe(200);
    const detailData = await detailRes.json();
    expect(detailData.title).toBe('Triple An Integer Updated');
    expect(detailData.runs.length).toBe(1);
    expect(detailData.runs[0].verdict).toBe('PASSED');
  });

  it("4. Ownership isolation: Visitor B cannot read, update, or run Visitor A's custom problem", async () => {
    visitorBClient = new TestClient();
    // Initialize Visitor B session with a distinct visitor_id
    await visitorBClient.request('/api/problems');

    const visitorACookie = visitorAClient.cookies.get('visitor_id');
    const visitorBCookie = visitorBClient.cookies.get('visitor_id');
    expect(visitorACookie).not.toBe(visitorBCookie);

    // Visitor B attempts GET
    const getRes = await visitorBClient.request(`/api/custom-problems/${customProblemId}`);
    expect(getRes.status).toBe(403);
    const getErr = await getRes.json();
    expect(getErr.error).toContain('Forbidden');

    // Visitor B attempts PUT
    const putRes = await visitorBClient.request(`/api/custom-problems/${customProblemId}`, {
      method: 'PUT',
      body: { title: 'Hacked Title' },
    });
    expect(putRes.status).toBe(403);

    // Visitor B attempts POST run
    const runRes = await visitorBClient.request(`/api/custom-problems/${customProblemId}/run`, {
      method: 'POST',
      body: {},
    });
    expect(runRes.status).toBe(403);
  });

  it('5. Admin can view anonymous custom problems and promote one to official problem', async () => {
    const admin = await createAdminClient();

    // Admin lists custom problems
    const listRes = await admin.request('/api/admin/custom-problems');
    expect(listRes.status).toBe(200);
    const adminCustomProblems = await listRes.json();
    const foundCustom = adminCustomProblems.find((cp: any) => cp.id === customProblemId);
    expect(foundCustom).toBeDefined();
    expect(foundCustom.run_count).toBeGreaterThanOrEqual(1);

    // Admin fetches detailed view
    const detailRes = await admin.request(`/api/admin/custom-problems/${customProblemId}`);
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.id).toBe(customProblemId);
    expect(detail.visitor).toBeDefined();
    expect(detail.runs.length).toBeGreaterThanOrEqual(1);

    // Admin promotes custom problem to official public problem
    const promoteSlug = `promoted-triple-${Date.now()}`;
    const promoteRes = await admin.request('/api/admin/problems', {
      method: 'POST',
      body: {
        title: 'Triple Number Official',
        slug: promoteSlug,
        difficulty: 'Easy',
        description_md: detail.problem_statement,
        starter_code: SAMPLE_SOLUTION,
        test_harness_code: SAMPLE_HARNESS,
        is_published: 1,
        source_custom_problem_id: customProblemId,
        test_cases: [
          {
            input_display: '5',
            input_payload: '5',
            expected_output: '15',
            is_hidden: 0,
            sort_order: 1,
          },
        ],
      },
    });

    expect(promoteRes.status).toBe(201);
    const promoteData = await promoteRes.json();
    expect(promoteData.success).toBe(true);
    expect(promoteData.id).toBeDefined();
    promotedProblemId = promoteData.id;

    // Verify custom problem now records promoted_problem_id
    const updatedCustomRes = await admin.request(`/api/admin/custom-problems/${customProblemId}`);
    const updatedCustom = await updatedCustomRes.json();
    expect(updatedCustom.promoted_problem_id).toBe(promoteData.id);
    expect(updatedCustom.is_promoted).toBe(true);
    expect(updatedCustom.promoted_problem?.slug).toBe(promoteSlug);

    // Verify filter=promoted returns it
    const filteredRes = await admin.request('/api/admin/custom-problems?filter=promoted');
    const filtered = await filteredRes.json();
    const foundPromoted = filtered.find((cp: any) => cp.id === customProblemId);
    expect(foundPromoted).toBeDefined();
  });

  it('6. Admin overview and visitor drilldown include custom problem metrics', async () => {
    const admin = await createAdminClient();

    // Overview stats
    const overviewRes = await admin.request('/api/admin/overview');
    expect(overviewRes.status).toBe(200);
    const overview = await overviewRes.json();
    expect(overview.totalCustomProblems).toBeGreaterThanOrEqual(1);
    expect(overview.totalCustomRuns).toBeGreaterThanOrEqual(1);

    // Visitor drilldown
    const visitorIdA = visitorAClient.cookies.get('visitor_id');
    expect(visitorIdA).toBeDefined();

    const visitorRes = await admin.request(`/api/admin/visitors/${visitorIdA}`);
    expect(visitorRes.status).toBe(200);
    const visitorData = await visitorRes.json();
    expect(visitorData.customProblems).toBeDefined();
    expect(Array.isArray(visitorData.customProblems)).toBe(true);
    const found = visitorData.customProblems.find((cp: any) => cp.id === customProblemId);
    expect(found).toBeDefined();
  });

  it('7. Enforces payload size limits on anonymous custom problems', async () => {
    const client = new TestClient();

    // Statement > 20KB
    const hugeStatement = 'A'.repeat(21 * 1024);
    const res1 = await client.request('/api/custom-problems', {
      method: 'POST',
      body: { problem_statement: hugeStatement },
    });
    expect(res1.status).toBe(400);
    const err1 = await res1.json();
    expect(err1.error).toContain('limit');

    // Code > 50KB
    const hugeCode = 'B'.repeat(51 * 1024);
    const res2 = await client.request('/api/custom-problems', {
      method: 'POST',
      body: { code: hugeCode },
    });
    expect(res2.status).toBe(400);

    // > 10 custom test cases
    const elevenCases = Array.from({ length: 11 }, (_, i) => ({
      stdin: `${i}`,
      expected_output: `${i}`,
    }));
    const res3 = await client.request('/api/custom-problems', {
      method: 'POST',
      body: { custom_test_cases: elevenCases },
    });
    expect(res3.status).toBe(400);
    const err3 = await res3.json();
    expect(err3.error).toContain('Maximum 10');
  });

  it('8. Safely deletes problem and unlinks promoted reference', async () => {
    const admin = await createAdminClient();

    // Delete the first created problem
    const delRes = await admin.request(`/api/admin/problems/${createdProblemId}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
    const delData = await delRes.json();
    expect(delData.success).toBe(true);

    // Problem should now return 404
    const getRes = await admin.request(`/api/admin/problems/${createdProblemId}`);
    expect(getRes.status).toBe(404);

    // Delete promoted problem so database returns to clean state
    if (promotedProblemId) {
      const delPromoted = await admin.request(`/api/admin/problems/${promotedProblemId}`, {
        method: 'DELETE',
      });
      expect(delPromoted.status).toBe(200);
    }
  });

  it('9. Supports code-only mode (test_cases_enabled=false) and toggling test cases on/off', async () => {
    const client = new TestClient();
    await client.request('/api/problems');

    // Create custom problem with test cases disabled
    const createRes = await client.request('/api/custom-problems', {
      method: 'POST',
      body: {
        title: 'Direct Run Experiment',
        test_cases_enabled: false,
      },
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.id).toBeDefined();
    expect(created.test_cases_enabled).toBe(false);

    const directId = created.id;

    // Fetch details and verify mode persisted
    const detailRes = await client.request(`/api/custom-problems/${directId}`);
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.test_cases_enabled).toBe(false);
    expect(detail.code).toContain('System.out.println');

    // Run valid Java code directly without specifying test cases
    const runValid = await client.request(`/api/custom-problems/${directId}/run`, {
      method: 'POST',
      body: {
        code: `
public class Main {
    public static void main(String[] args) {
        System.out.println("Line 1");
        System.out.println("Line 2");
    }
}
`,
        test_cases_enabled: false,
      },
    });
    expect(runValid.status).toBe(200);
    const validData = await runValid.json();
    expect(validData.verdict).toBe('EXECUTED');
    expect(validData.test_cases_enabled).toBe(false);
    expect(validData.stdout).toContain('Line 1');
    expect(validData.stdout).toContain('Line 2');
    expect(validData.results).toEqual([]);

    // Run code with compile error -> COMPILE_ERROR with diagnostic
    const runCompileErr = await client.request(`/api/custom-problems/${directId}/run`, {
      method: 'POST',
      body: {
        code: `public class Main { public static void main(String[] args) { int x = ; } }`,
        test_cases_enabled: false,
      },
    });
    expect(runCompileErr.status).toBe(200);
    const compileData = await runCompileErr.json();
    expect(compileData.verdict).toBe('COMPILE_ERROR');
    expect(compileData.error_output).toContain('error:');

    // Run code with runtime error after printing -> RUNTIME_ERROR with partial stdout + stack trace
    const runRuntimeErr = await client.request(`/api/custom-problems/${directId}/run`, {
      method: 'POST',
      body: {
        code: `
public class Main {
    public static void main(String[] args) {
        System.out.println("Partial output");
        int[] arr = new int[1];
        System.out.println(arr[5]);
    }
}
`,
        test_cases_enabled: false,
      },
    });
    expect(runRuntimeErr.status).toBe(200);
    const runtimeData = await runRuntimeErr.json();
    expect(runtimeData.verdict).toBe('RUNTIME_ERROR');
    expect(runtimeData.stdout).toContain('Partial output');
    expect(runtimeData.stderr).toContain('ArrayIndexOutOfBoundsException');
    expect(runtimeData.error_output).toContain('ArrayIndexOutOfBoundsException');

    // Enabling test cases without specifying any test case returns 400
    const runMissingCases = await client.request(`/api/custom-problems/${directId}/run`, {
      method: 'POST',
      body: {
        code: `public class Main { public static void main(String[] args) { System.out.println("hi"); } }`,
        test_cases_enabled: true,
        custom_test_cases: [],
      },
    });
    expect(runMissingCases.status).toBe(400);
    const missingCasesErr = await runMissingCases.json();
    expect(missingCasesErr.error).toContain('At least one test case is required');

    // Specifying test cases when enabled runs and validates against them
    const runWithCases = await client.request(`/api/custom-problems/${directId}/run`, {
      method: 'POST',
      body: {
        code: `
import java.util.Scanner;
public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        System.out.println(sc.nextInt() * 2);
    }
}
`,
        test_cases_enabled: true,
        custom_test_cases: [{ stdin: '6\n', expected_output: '12' }],
      },
    });
    expect(runWithCases.status).toBe(200);
    const withCasesData = await runWithCases.json();
    expect(withCasesData.verdict).toBe('PASSED');
    expect(withCasesData.test_cases_enabled).toBe(true);
    expect(withCasesData.passedCount).toBe(1);

    // Disabling test cases again preserves saved test cases while bypassing them on execution
    const runDisabledAgain = await client.request(`/api/custom-problems/${directId}/run`, {
      method: 'POST',
      body: {
        code: `public class Main { public static void main(String[] args) { System.out.println("Direct again"); } }`,
        test_cases_enabled: false,
      },
    });
    expect(runDisabledAgain.status).toBe(200);
    const disabledAgainData = await runDisabledAgain.json();
    expect(disabledAgainData.verdict).toBe('EXECUTED');
    expect(disabledAgainData.test_cases_enabled).toBe(false);
    expect(disabledAgainData.stdout?.trim()).toBe('Direct again');

    // Saved test cases are still preserved in DB when inspected
    const afterDetailRes = await client.request(`/api/custom-problems/${directId}`);
    const afterDetail = await afterDetailRes.json();
    expect(afterDetail.test_cases_enabled).toBe(false);
    expect(afterDetail.custom_test_cases).toHaveLength(1);
    expect(afterDetail.custom_test_cases[0].stdin).toBe('6\n');

    // Admin detail view reflects test_cases_enabled metadata on problem & runs
    const admin = await createAdminClient();
    const adminDetailRes = await admin.request(`/api/admin/custom-problems/${directId}`);
    expect(adminDetailRes.status).toBe(200);
    const adminDetail = await adminDetailRes.json();
    expect(adminDetail.test_cases_enabled).toBe(false);
    expect(adminDetail.runs.length).toBeGreaterThanOrEqual(5);
    expect(adminDetail.runs[0].test_cases_enabled).toBe(false);
    expect(adminDetail.runs[0].total_count).toBeNull();
  });

  it('10. Admin can delete individual custom problem sessions and clean empty unused drafts', async () => {
    const admin = await createAdminClient();
    const visitor = new TestClient();
    await visitor.request('/api/problems');

    // Create 1 empty untouched draft and 1 active problem with statement
    const emptyRes = await visitor.request('/api/custom-problems', {
      method: 'POST',
      body: { title: 'Empty Draft', problem_statement: '' },
    });
    expect(emptyRes.status).toBe(201);
    const { id: emptyId } = await emptyRes.json();

    const activeRes = await visitor.request('/api/custom-problems', {
      method: 'POST',
      body: { title: 'Active Problem', problem_statement: 'Solve X' },
    });
    expect(activeRes.status).toBe(201);
    const { id: activeId } = await activeRes.json();

    // Unauthenticated delete must be rejected
    const unauthDel = await visitor.request(`/api/admin/custom-problems/${emptyId}`, {
      method: 'DELETE',
    });
    expect(unauthDel.status).toBe(401);

    // Cleanup removes empty untouched draft but preserves active problem
    const cleanupRes = await admin.request('/api/admin/custom-problems/cleanup', {
      method: 'POST',
    });
    expect(cleanupRes.status).toBe(200);
    const cleanupData = await cleanupRes.json();
    expect(cleanupData.success).toBe(true);
    expect(cleanupData.deletedCount).toBeGreaterThanOrEqual(1);

    const checkEmptyRes = await admin.request(`/api/admin/custom-problems/${emptyId}`);
    expect(checkEmptyRes.status).toBe(404);

    const checkActiveRes = await admin.request(`/api/admin/custom-problems/${activeId}`);
    expect(checkActiveRes.status).toBe(200);

    // Individual delete removes the active custom problem session
    const delActiveRes = await admin.request(`/api/admin/custom-problems/${activeId}`, {
      method: 'DELETE',
    });
    expect(delActiveRes.status).toBe(200);
    const delActiveData = await delActiveRes.json();
    expect(delActiveData.success).toBe(true);
    expect(delActiveData.deletedId).toBe(activeId);

    const afterDelRes = await admin.request(`/api/admin/custom-problems/${activeId}`);
    expect(afterDelRes.status).toBe(404);

    // Deleting non-existent ID returns 404
    const notFoundDel = await admin.request(`/api/admin/custom-problems/${activeId}`, {
      method: 'DELETE',
    });
    expect(notFoundDel.status).toBe(404);
  });

  it('11. Admin can delete anonymous visitor sessions and clean unused bloated visitors', async () => {
    const admin = await createAdminClient();

    // Unused idle visitor (only visited /api/problems and created an empty draft with 0 runs)
    const idleVisitor = new TestClient();
    await idleVisitor.request('/api/problems');
    const idleVisitorId = idleVisitor.cookies.get('visitor_id')!;
    expect(idleVisitorId).toBeDefined();
    await idleVisitor.request('/api/custom-problems', {
      method: 'POST',
      body: { title: 'Unused Session Draft', problem_statement: '' },
    });

    // Active visitor who submitted code to a problem
    const activeVisitor = new TestClient();
    await activeVisitor.request('/api/problems');
    const activeVisitorId = activeVisitor.cookies.get('visitor_id')!;
    expect(activeVisitorId).toBeDefined();
    const submitRes = await activeVisitor.request('/api/problems/two-sum/submit', {
      method: 'POST',
      body: { code: 'class Solution { public int[] twoSum(int[] nums, int target) { return new int[]{0, 0}; } }' },
    });
    expect(submitRes.status).toBe(200);

    // Unauthenticated delete is blocked
    const unauthDel = await idleVisitor.request(`/api/admin/visitors/${idleVisitorId}`, {
      method: 'DELETE',
    });
    expect(unauthDel.status).toBe(401);

    // Cleanup removes idle visitor (and its empty draft/visits) but keeps active visitor
    const cleanupRes = await admin.request('/api/admin/visitors/cleanup', {
      method: 'POST',
    });
    expect(cleanupRes.status).toBe(200);
    const cleanupData = await cleanupRes.json();
    expect(cleanupData.success).toBe(true);
    expect(cleanupData.deletedVisitors).toBeGreaterThanOrEqual(1);

    const idleAfterCleanup = await admin.request(`/api/admin/visitors/${idleVisitorId}`);
    expect(idleAfterCleanup.status).toBe(404);

    const activeAfterCleanup = await admin.request(`/api/admin/visitors/${activeVisitorId}`);
    expect(activeAfterCleanup.status).toBe(200);

    // Individual delete removes the active visitor and its submissions/visits cleanly
    const delActiveRes = await admin.request(`/api/admin/visitors/${activeVisitorId}`, {
      method: 'DELETE',
    });
    expect(delActiveRes.status).toBe(200);
    const delActiveData = await delActiveRes.json();
    expect(delActiveData.success).toBe(true);
    expect(delActiveData.deletedVisitors).toBe(1);
    expect(delActiveData.deletedSubmissions).toBeGreaterThanOrEqual(1);

    const activeAfterDelete = await admin.request(`/api/admin/visitors/${activeVisitorId}`);
    expect(activeAfterDelete.status).toBe(404);

    // Non-existent visitor returns 404
    const notFoundRes = await admin.request(`/api/admin/visitors/${activeVisitorId}`, {
      method: 'DELETE',
    });
    expect(notFoundRes.status).toBe(404);
  });

  it('12. Defaults custom problems to extended 3m timeout while letting users and admins toggle 3s bound', async () => {
    const client = new TestClient();
    await client.request('/api/problems');

    // Creating a custom problem without specifying time_limit_enabled defaults to false (3m extended timeout)
    const createRes = await client.request('/api/custom-problems', {
      method: 'POST',
      body: {
        title: 'Long Execution Test',
        test_cases_enabled: false,
      },
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.time_limit_enabled).toBe(false);

    const slowCode = `
public class Main {
    public static void main(String[] args) throws Exception {
        Thread.sleep(3250);
        System.out.println("Completed after 3.25s");
    }
}
`;

    // Default extended timeout (time_limit_enabled = false -> 3m max) completes 3.25s sleep cleanly
    const defaultExtendedRun = await client.request(`/api/custom-problems/${created.id}/run`, {
      method: 'POST',
      body: {
        code: slowCode,
        test_cases_enabled: false,
      },
    });
    expect(defaultExtendedRun.status).toBe(200);
    const defaultData = await defaultExtendedRun.json();
    expect(defaultData.verdict).toBe('EXECUTED');
    expect(defaultData.time_limit_enabled).toBe(false);
    expect(defaultData.stdout?.trim()).toBe('Completed after 3.25s');
    expect(defaultData.runtime_ms).toBeGreaterThanOrEqual(3000);

    // Explicit opt-in to strict 3s bound (time_limit_enabled = true) hits TIME_LIMIT_EXCEEDED
    const boundedRun = await client.request(`/api/custom-problems/${created.id}/run`, {
      method: 'POST',
      body: {
        code: slowCode,
        test_cases_enabled: false,
        time_limit_enabled: true,
      },
    });
    expect(boundedRun.status).toBe(200);
    const boundedData = await boundedRun.json();
    expect(boundedData.verdict).toBe('TIME_LIMIT_EXCEEDED');
    expect(boundedData.time_limit_enabled).toBe(true);

    // Admin can toggle timeout policy on anonymous custom problem via PATCH
    const admin = await createAdminClient();
    const patchRes = await admin.request(`/api/admin/custom-problems/${created.id}`, {
      method: 'PATCH',
      body: { time_limit_enabled: false },
    });
    expect(patchRes.status).toBe(200);
    const patchData = await patchRes.json();
    expect(patchData.time_limit_enabled).toBe(false);

    const adminDetailRes = await admin.request(`/api/admin/custom-problems/${created.id}`);
    expect(adminDetailRes.status).toBe(200);
    const adminDetail = await adminDetailRes.json();
    expect(adminDetail.time_limit_enabled).toBe(false);
  }, 20000);

  it('13. Admin UI APIs default curated problems/dry-runs to 3s bound and allow enabling 3m max timeout', async () => {
    const admin = await createAdminClient();
    const publicClient = new TestClient();
    await publicClient.request('/api/problems');

    const slowHarness = `
public class Main {
    public static void main(String[] args) {
        Solution sol = new Solution();
        int res = sol.solve();
        boolean ok = (res == 42);
        System.out.println("---TEST_RESULT_START---");
        System.out.println("{\\"testIndex\\":0,\\"passed\\":" + ok + ",\\"input\\":\\"1\\",\\"expected\\":\\"42\\",\\"actual\\":\\"" + res + "\\"}");
        System.out.println("---TEST_RESULT_END---");
        System.out.println("---SUMMARY_START---");
        System.out.println("{\\"passedCount\\":" + (ok ? 1 : 0) + ",\\"totalCount\\":1,\\"allPassed\\":" + ok + "}");
        System.out.println("---SUMMARY_END---");
    }
}
`;
    const slowSolution = `
public class Solution {
    public int solve() {
        try {
            Thread.sleep(3250);
        } catch (InterruptedException ignored) {}
        return 42;
    }
}
`;

    // Dry-run defaults to 3s bound -> TLE
    const defaultDryRun = await admin.request('/api/admin/problems/dry-run', {
      method: 'POST',
      body: {
        solution_code: slowSolution,
        test_harness_code: slowHarness,
      },
    });
    expect(defaultDryRun.status).toBe(200);
    const defaultDryRunData = await defaultDryRun.json();
    expect(defaultDryRunData.verdict).toBe('TIME_LIMIT_EXCEEDED');
    expect(defaultDryRunData.time_limit_enabled).toBe(true);

    // Dry-run with admin enabling extended 3m timeout -> ACCEPTED
    const extendedDryRun = await admin.request('/api/admin/problems/dry-run', {
      method: 'POST',
      body: {
        solution_code: slowSolution,
        test_harness_code: slowHarness,
        time_limit_enabled: false,
      },
    });
    expect(extendedDryRun.status).toBe(200);
    const extendedDryRunData = await extendedDryRun.json();
    expect(extendedDryRunData.verdict).toBe('ACCEPTED');
    expect(extendedDryRunData.time_limit_enabled).toBe(false);
    expect(extendedDryRunData.runtime_ms).toBeGreaterThanOrEqual(3000);

    // Admin creates official problem defaulting to 3s bound
    const slug = `extended-timeout-test-${Date.now()}`;
    const createRes = await admin.request('/api/admin/problems', {
      method: 'POST',
      body: {
        title: 'Extended Timeout Problem',
        slug,
        difficulty: 'Medium',
        description_md: 'Tests admin extended timeout toggle.',
        starter_code: 'class Solution {\n    public int solve() { return 0; }\n}',
        test_harness_code: slowHarness,
        is_published: 1,
        test_cases: [
          { input_display: '1', input_payload: '1', expected_output: '42', is_hidden: 0, sort_order: 1 },
        ],
      },
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.time_limit_enabled).toBe(true);

    // Bounded official problem hits TLE on public run
    const boundedRun = await publicClient.request(`/api/problems/${slug}/run`, {
      method: 'POST',
      body: { code: slowSolution },
    });
    expect(boundedRun.status).toBe(200);
    const boundedRunData = await boundedRun.json();
    expect(boundedRunData.verdict).toBe('TIME_LIMIT_EXCEEDED');
    expect(boundedRunData.time_limit_enabled).toBe(true);

    // Admin enables extended 3m timeout via PUT
    const updateRes = await admin.request(`/api/admin/problems/${created.id}`, {
      method: 'PUT',
      body: {
        title: 'Extended Timeout Problem',
        slug,
        difficulty: 'Medium',
        description_md: 'Tests admin extended timeout toggle.',
        starter_code: 'class Solution {\n    public int solve() { return 0; }\n}',
        test_harness_code: slowHarness,
        is_published: 1,
        time_limit_enabled: false,
        test_cases: [
          { input_display: '1', input_payload: '1', expected_output: '42', is_hidden: 0, sort_order: 1 },
        ],
      },
    });
    expect(updateRes.status).toBe(200);

    // Admin detail & public detail both reflect time_limit_enabled = false
    const adminProbDetail = await admin.request(`/api/admin/problems/${created.id}`);
    const adminProbData = await adminProbDetail.json();
    expect(adminProbData.time_limit_enabled).toBe(false);

    const publicProbDetail = await publicClient.request(`/api/problems/${slug}`);
    const publicProbData = await publicProbDetail.json();
    expect(publicProbData.time_limit_enabled).toBe(false);

    // Public run and submit now succeed with extended 3m timeout
    const extRun = await publicClient.request(`/api/problems/${slug}/run`, {
      method: 'POST',
      body: { code: slowSolution },
    });
    expect(extRun.status).toBe(200);
    const extRunData = await extRun.json();
    expect(extRunData.verdict).toBe('ACCEPTED');
    expect(extRunData.time_limit_enabled).toBe(false);
    expect(extRunData.runtime_ms).toBeGreaterThanOrEqual(3000);

    const extSubmit = await publicClient.request(`/api/problems/${slug}/submit`, {
      method: 'POST',
      body: { code: slowSolution },
    });
    expect(extSubmit.status).toBe(200);
    const extSubmitData = await extSubmit.json();
    expect(extSubmitData.verdict).toBe('ACCEPTED');
    expect(extSubmitData.time_limit_enabled).toBe(false);

    // Clean up created problem
    const delRes = await admin.request(`/api/admin/problems/${created.id}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
  }, 30000);

  it('14. Global backend/Admin timeout disable enforces 3s bound for anonymous users even on custom problems', async () => {
    const admin = await createAdminClient();
    const anonClient = new TestClient();
    await anonClient.request('/api/problems');

    // Verify unauthenticated visitor cannot toggle /api/admin/settings
    const unauthSettings = await anonClient.request('/api/admin/settings', {
      method: 'PUT',
      body: { extended_timeout_enabled: false },
    });
    expect(unauthSettings.status).toBe(401);

    // 1. Anonymous user creates a custom problem while global extended timeout is enabled -> 3m default
    const cpRes = await anonClient.request('/api/custom-problems', {
      method: 'POST',
      body: {
        title: 'Anon Global Kill Switch Test',
        test_cases_enabled: false,
      },
    });
    expect(cpRes.status).toBe(201);
    const cp = await cpRes.json();
    expect(cp.time_limit_enabled).toBe(false);
    expect(cp.extended_timeout_allowed).toBe(true);

    // Admin creates a published problem with extended timeout opted in
    const slug = `global-switch-curated-${Date.now()}`;
    const slowHarness = `
public class Main {
    public static void main(String[] args) {
        Solution sol = new Solution();
        int res = sol.solve();
        boolean ok = (res == 1);
        System.out.println("---TEST_RESULT_START---");
        System.out.println("{\\"testIndex\\":0,\\"passed\\":" + ok + ",\\"input\\":\\"1\\",\\"expected\\":\\"1\\",\\"actual\\":\\"" + res + "\\"}");
        System.out.println("---TEST_RESULT_END---");
        System.out.println("---SUMMARY_START---");
        System.out.println("{\\"passedCount\\":" + (ok ? 1 : 0) + ",\\"totalCount\\":1,\\"allPassed\\":" + ok + "}");
        System.out.println("---SUMMARY_END---");
    }
}
`;
    const slowSolution = `
public class Solution {
    public int solve() {
        try {
            Thread.sleep(3250);
        } catch (InterruptedException ignored) {}
        return 1;
    }
}
`;
    const curatedRes = await admin.request('/api/admin/problems', {
      method: 'POST',
      body: {
        title: 'Curated Timeout Global Test',
        slug,
        difficulty: 'Easy',
        description_md: 'Tests global kill switch.',
        starter_code: 'class Solution {\n    public int solve() { return 0; }\n}',
        test_harness_code: slowHarness,
        is_published: 1,
        time_limit_enabled: false,
        test_cases: [
          { input_display: '1', input_payload: '1', expected_output: '1', is_hidden: 0, sort_order: 1 },
        ],
      },
    });
    expect(curatedRes.status).toBe(201);
    const curated = await curatedRes.json();

    const slowMain = `
public class Main {
    public static void main(String[] args) throws Exception {
        Thread.sleep(3250);
        System.out.println("Done after 3.25s");
    }
}
`;

    try {
      // 2. Admin disables extended timeout globally from backend settings
      const disableRes = await admin.request('/api/admin/settings', {
        method: 'PUT',
        body: { extended_timeout_enabled: false },
      });
      expect(disableRes.status).toBe(200);
      const disableData = await disableRes.json();
      expect(disableData.extended_timeout_enabled).toBe(false);

      // Public runtime config reports disabled
      const cfgRes = await anonClient.request('/api/runtime-config');
      expect(cfgRes.status).toBe(200);
      const cfg = await cfgRes.json();
      expect(cfg.extended_timeout_enabled).toBe(false);

      // Existing custom problem now reports effective time_limit_enabled = true and extended_timeout_allowed = false
      const existingGet = await anonClient.request(`/api/custom-problems/${cp.id}`);
      const existingData = await existingGet.json();
      expect(existingData.time_limit_enabled).toBe(true);
      expect(existingData.extended_timeout_allowed).toBe(false);

      // Newly created custom problem attempting time_limit_enabled: false is forced to 3s bound
      const newCpRes = await anonClient.request('/api/custom-problems', {
        method: 'POST',
        body: {
          title: 'Cannot Bypass When Disabled',
          test_cases_enabled: false,
          time_limit_enabled: false,
        },
      });
      expect(newCpRes.status).toBe(201);
      const newCp = await newCpRes.json();
      expect(newCp.time_limit_enabled).toBe(true);
      expect(newCp.extended_timeout_allowed).toBe(false);

      // Running existing custom problem (even sending time_limit_enabled: false) hits TIME_LIMIT_EXCEEDED at 3s
      const blockedCustomRun = await anonClient.request(`/api/custom-problems/${cp.id}/run`, {
        method: 'POST',
        body: {
          code: slowMain,
          test_cases_enabled: false,
          time_limit_enabled: false,
        },
      });
      expect(blockedCustomRun.status).toBe(200);
      const blockedCustomData = await blockedCustomRun.json();
      expect(blockedCustomData.verdict).toBe('TIME_LIMIT_EXCEEDED');
      expect(blockedCustomData.time_limit_enabled).toBe(true);
      expect(blockedCustomData.extended_timeout_allowed).toBe(false);

      // Curated official problem with time_limit_enabled=false also enforces 3s bound now
      const curatedDetail = await anonClient.request(`/api/problems/${slug}`);
      const curatedDetailData = await curatedDetail.json();
      expect(curatedDetailData.time_limit_enabled).toBe(true);
      expect(curatedDetailData.extended_timeout_allowed).toBe(false);

      const blockedCuratedRun = await anonClient.request(`/api/problems/${slug}/run`, {
        method: 'POST',
        body: { code: slowSolution },
      });
      expect(blockedCuratedRun.status).toBe(200);
      const blockedCuratedData = await blockedCuratedRun.json();
      expect(blockedCuratedData.verdict).toBe('TIME_LIMIT_EXCEEDED');
      expect(blockedCuratedData.time_limit_enabled).toBe(true);

      // 3. Admin re-enables global extended timeout -> existing custom problem resumes 3m extended timeout
      const reenableRes = await admin.request('/api/admin/settings', {
        method: 'PUT',
        body: { extended_timeout_enabled: true },
      });
      expect(reenableRes.status).toBe(200);

      const resumedCustomRun = await anonClient.request(`/api/custom-problems/${cp.id}/run`, {
        method: 'POST',
        body: {
          code: slowMain,
          test_cases_enabled: false,
        },
      });
      expect(resumedCustomRun.status).toBe(200);
      const resumedData = await resumedCustomRun.json();
      expect(resumedData.verdict).toBe('EXECUTED');
      expect(resumedData.time_limit_enabled).toBe(false);
      expect(resumedData.extended_timeout_allowed).toBe(true);

      // 4. Admin locks ONE specific custom problem session to 3s -> anonymous PUT/run cannot override it
      const lockRes = await admin.request(`/api/admin/custom-problems/${cp.id}`, {
        method: 'PATCH',
        body: { time_limit_enabled: true },
      });
      expect(lockRes.status).toBe(200);
      const lockData = await lockRes.json();
      expect(lockData.time_limit_locked_by_admin).toBe(true);
      expect(lockData.time_limit_enabled).toBe(true);

      const lockedPut = await anonClient.request(`/api/custom-problems/${cp.id}`, {
        method: 'PUT',
        body: { time_limit_enabled: false },
      });
      const lockedPutData = await lockedPut.json();
      expect(lockedPutData.time_limit_enabled).toBe(true);
      expect(lockedPutData.time_limit_locked_by_admin).toBe(true);

      const lockedRun = await anonClient.request(`/api/custom-problems/${cp.id}/run`, {
        method: 'POST',
        body: {
          code: slowMain,
          test_cases_enabled: false,
          time_limit_enabled: false,
        },
      });
      const lockedRunData = await lockedRun.json();
      expect(lockedRunData.verdict).toBe('TIME_LIMIT_EXCEEDED');
      expect(lockedRunData.time_limit_locked_by_admin).toBe(true);

      // 5. Env override EXTENDED_TIMEOUT_ENABLED=false forces 3s even when DB setting is ON
      const prevEnv = process.env.EXTENDED_TIMEOUT_ENABLED;
      try {
        process.env.EXTENDED_TIMEOUT_ENABLED = 'false';
        const envCfgRes = await anonClient.request('/api/runtime-config');
        const envCfg = await envCfgRes.json();
        expect(envCfg.extended_timeout_enabled).toBe(false);
        expect(envCfg.locked_by_env).toBe(true);

        const envBlockedRun = await anonClient.request(`/api/custom-problems/${newCp.id}/run`, {
          method: 'POST',
          body: { code: slowMain, test_cases_enabled: false, time_limit_enabled: false },
        });
        const envBlockedData = await envBlockedRun.json();
        expect(envBlockedData.verdict).toBe('TIME_LIMIT_EXCEEDED');
        expect(envBlockedData.extended_timeout_allowed).toBe(false);
      } finally {
        if (prevEnv === undefined) {
          delete process.env.EXTENDED_TIMEOUT_ENABLED;
        } else {
          process.env.EXTENDED_TIMEOUT_ENABLED = prevEnv;
        }
      }
    } finally {
      // Restore DB setting to enabled and clean up created curated problem
      await admin.request('/api/admin/settings', {
        method: 'PUT',
        body: { extended_timeout_enabled: true },
      });
      await admin.request(`/api/admin/problems/${curated.id}`, {
        method: 'DELETE',
      });
    }
  }, 45000);
});
