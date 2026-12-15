// Private, per-link, per-environment draft storage. Never publishes a draft.
export async function draftVault(token, namespace, storage = localStorage) {
  const encoder = new TextEncoder();
  const hash = (s) => crypto.subtle.digest('SHA-256', encoder.encode(s));
  const hex = (bytes) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  const name = 'gaby-draft-v1:' + namespace + ':' + hex(await hash('draft-id:' + namespace + ':' + token));
  const key = await crypto.subtle.importKey('raw', await hash('draft-key:' + namespace + ':' + token), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const aad = encoder.encode(name);
  let expected = storage.getItem(name);
  function check() {
    if (storage.getItem(name) !== expected) throw Error('Outro painel alterou o rascunho. Reabra o painel antes de continuar.');
  }
  return {
    async load() {
      if (!expected) return null;
      const { iv, data } = JSON.parse(expected);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(iv), additionalData: aad }, key, Uint8Array.from(data));
      const value = JSON.parse(new TextDecoder().decode(plain));
      if (value.version !== 1 || !value.settings || !Array.isArray(value.settings.services)) throw Error('Rascunho inválido.');
      return value;
    },
    async save(value) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, encoder.encode(JSON.stringify({ ...value, version: 1 })));
      check();
      const raw = JSON.stringify({ iv: Array.from(iv), data: Array.from(new Uint8Array(data)) });
      storage.setItem(name, raw);
      expected = raw;
    },
    clear() {
      check();
      storage.removeItem(name);
      expected = null;
    },
  };
}
