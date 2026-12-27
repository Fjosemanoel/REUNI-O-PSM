(function (global) {
  'use strict';

  function createStorage(key) {
    return {
      save: function (value) {
        try {
          localStorage.setItem(key, JSON.stringify(value));
          return true;
        } catch (error) {
          console.error('Falha ao salvar dados locais.', error);
          return false;
        }
      },
      load: function (fallback) {
        try {
          const raw = localStorage.getItem(key);
          return raw ? JSON.parse(raw) : fallback;
        } catch (error) {
          console.error('Falha ao carregar dados locais.', error);
          return fallback;
        }
      },
      clear: function () {
        localStorage.removeItem(key);
      }
    };
  }

  let databasePromise;
  function openProjectDatabase() {
    if (!databasePromise) {
      databasePromise = new Promise((resolve, reject) => {
        if (!global.indexedDB) {
          reject(new Error('Armazenamento local ampliado indisponível.'));
          return;
        }
        const request = global.indexedDB.open('psm-local-projects', 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('projects')) {
            request.result.createObjectStore('projects');
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Feche outras abas do PSM para acessar os dados locais.'));
      }).catch(error => {
        databasePromise = null;
        throw error;
      });
    }
    return databasePromise;
  }

  async function readLargeProject(key) {
    const database = await openProjectDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('projects', 'readonly');
      const request = transaction.objectStore('projects').get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  async function writeLargeProject(key, serialized) {
    const database = await openProjectDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('projects', 'readwrite');
      transaction.objectStore('projects').put(serialized, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  global.PSMStorage = Object.freeze({ create: createStorage, readLargeProject, writeLargeProject });
})(window);
