import { DeleteAccountSchema } from '../account.js';
import { trace } from '../../test-utils/trace.js';

describe('DeleteAccountSchema (FR-025)', () => {
  it('accepts exact confirmation "DELETE"', () => {
    const parsed = DeleteAccountSchema.parse({ confirmation: 'DELETE' });
    expect(parsed).toEqual({ confirmation: 'DELETE' });
  });

  it('rejects missing or non-matching confirmation values', () => {
    trace("FR-025-AC-1");
    expect(() => DeleteAccountSchema.parse({})).toThrow();
    expect(() => DeleteAccountSchema.parse({ confirmation: '' })).toThrow();
    expect(() => DeleteAccountSchema.parse({ confirmation: 'delete' })).toThrow();
    expect(() => DeleteAccountSchema.parse({ confirmation: 'CONFIRM' })).toThrow();
  });
});
