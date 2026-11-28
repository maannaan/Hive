import { describe, expect, it } from 'vitest';
import { completeDemoTask } from './activities.js';

describe('completeDemoTask activity', () => {
  it('returns a structured completion result', async () => {
    const result = await completeDemoTask({
      taskName: 'example',
      taskId: '00000000-0000-4000-8000-000000000001',
    });
    expect(result.taskName).toBe('example');
    expect(result.message).toContain('example');
    expect(result.completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
