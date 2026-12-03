import {
  PROMPT_DEFINITIONS,
  promptChecksum,
  PromptRenderError,
  renderTemplate,
} from './prompt-registry.service';

describe('renderTemplate', () => {
  it('substitutes variables', () => {
    expect(renderTemplate('Hi {{name}}, {{n}}', { name: 'Ann', n: 3 })).toBe('Hi Ann, 3');
  });

  it('fails loudly on missing variables', () => {
    expect(() => renderTemplate('{{a}} {{b}}', { a: 1 })).toThrow(PromptRenderError);
  });

  it('every registered prompt renders with the variables InsightsService provides', () => {
    const vars = {
      accountName: 'a',
      platform: 'p',
      currency: 'USD',
      periodFrom: 'f',
      periodTo: 't',
      accountDeltas: 'd',
      campaigns: '[]',
    };
    for (const p of PROMPT_DEFINITIONS)
      expect(() => renderTemplate(p.template, vars)).not.toThrow();
  });
});

describe('prompt versions', () => {
  it('have unique (name, version) pairs', () => {
    const ids = PROMPT_DEFINITIONS.map((p) => `${p.name}@${p.version}`);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('checksum changes when the template changes', () => {
    const p = PROMPT_DEFINITIONS[0];
    expect(promptChecksum(p)).not.toBe(promptChecksum({ ...p, template: p.template + ' ' }));
  });
});
