// Saved fishing spots, kept in this browser's localStorage.
const Spots = (() => {
    const STORAGE_KEY = 'solunar.spots.v1';

    function list() {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
        } catch (e) {
            return [];
        }
    }

    function write(spots) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(spots));
            return true;
        } catch (e) {
            console.warn('Could not save spots', e);
            return false;
        }
    }

    function get(id) {
        return list().find(s => s.id === id) || null;
    }

    function add(spot) {
        const saved = { ...spot, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
        const spots = list();
        spots.push(saved);
        return write(spots) ? saved : null;
    }

    function update(id, changes) {
        write(list().map(s => (s.id === id ? { ...s, ...changes } : s)));
    }

    function remove(id) {
        write(list().filter(s => s.id !== id));
    }

    return { list, get, add, update, remove };
})();
