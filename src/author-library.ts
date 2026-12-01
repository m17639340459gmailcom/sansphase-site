import { escapeHTML as esc, filterItems } from './core.mjs';
import { uiText } from './ui-language.mjs';

type Classification = { category: string; subcategory: string };
type Book = Classification & { id: string; title: string; status: string; hasDraft: boolean; updatedAt: string };
type Category = { name: string; children: string[] };
type Guide = { id: string; title: string; status: string };
type Tag = { operation: 'add-category'; name: string } |
  { operation: 'add-subcategory'; category: string; name: string };

type Library = { books: Book[]; categories: Category[]; guide: Guide | null };
type LibraryActions = {
  edit: (kind: 'resource-center' | 'resources', id?: string) => void;
  reload: () => void;
  onDirty: (dirty: boolean) => void;
  onMove: (changed: boolean) => void;
  saveOrder: (ids: string[], expectedIds: string[]) => Promise<string[]>;
  saveClassification: (book: Book, classification: Classification) => Promise<Book>;
  addTag: (tag: Tag) => Promise<Category[]>;
  onSaved?: (type: 'order' | 'classification' | 'tag') => Promise<void>;
  onError: (error: unknown) => void;
};

function statusText(item: Pick<Book, 'status'>) {
  if (item.status === 'published') return uiText('已发布', 'Published');
  if (item.status === 'archived') return uiText('已归档', 'Archived');
  return uiText('草稿', 'Draft');
}

function options(values: string[], placeholder: string) {
  return `<option value="">${placeholder}</option>` +
    values.map((value) => `<option value="${esc(value)}">${esc(value)}</option>`).join('');
}

export function mountAuthorLibrary(root: HTMLElement, data: Library, actions: LibraryActions) {
  const books = new Map(data.books.map((book) => [book.id, book]));
  let baseline = [...books.keys()];
  let ids = [...baseline];
  let selected = ids[0];
  let categories = data.categories;
  let locked = false;
  let disposed = false;
  root.innerHTML = `
    <div class="author-list-tools author-library-toolbar">
      <button type="button" class="author-primary" data-library-new>${uiText('新建书籍', 'New book')}</button>
      <button type="button" data-library-toggle-tags aria-expanded="false" aria-controls="author-library-tag-form">${uiText('新增标签', 'Add tag')}</button>
      <button type="button" data-library-save-order>${uiText('保存顺序', 'Save order')}</button>
      <button type="button" data-library-reload>${uiText('重新加载', 'Reload')}</button>
    </div>
    <form id="author-library-tag-form" class="author-library-tags" data-library-add-tag hidden>
      <label>${uiText('类型', 'Type')}<select name="library-tag-type">
        <option value="main">${uiText('主标签', 'Main tag')}</option>
        <option value="sub">${uiText('子标签', 'Subtag')}</option>
      </select></label>
      <label data-library-parent hidden>${uiText('所属主标签', 'Parent tag')}<select name="library-tag-parent"></select></label>
      <label>${uiText('标签名称', 'Tag name')}<input name="library-tag-name" required maxlength="80"></label>
      <div class="author-library-actions">
        <button type="submit" data-library-create-tag>${uiText('添加', 'Add')}</button>
        <button type="button" data-library-cancel-tag>${uiText('取消', 'Cancel')}</button>
      </div>
    </form>
    <div class="author-library-layout">
      <section class="author-library-shelf" aria-labelledby="author-library-books-title">
        <header>
          <div class="author-library-shelf-heading"><h3 id="author-library-books-title">${uiText('书架', 'Bookshelf')}</h3><span data-library-count aria-live="polite"></span></div>
          <input class="author-library-search" type="search" data-library-search aria-label="${uiText('搜索书名', 'Search book titles')}" placeholder="${uiText('搜索书名', 'Search book titles')}" autocomplete="off">
        </header>
        <ul data-library-books></ul>
        <p class="author-description" data-library-empty hidden></p>
        ${data.guide ? `<footer class="author-library-guide">
          <h3>${uiText('教程', 'Tutorial')}</h3>
          <button type="button" data-library-edit-guide>${esc(data.guide.title)}</button>
        </footer>` : ''}
      </section>
      <section class="author-library-details" aria-labelledby="author-library-selected-title">
        <h3 id="author-library-selected-title"></h3>
        <p class="author-library-meta" data-library-book-status></p>
        <div class="author-library-actions" data-library-book-actions>
          <button type="button" data-library-edit>${uiText('编辑书籍', 'Edit book')}</button>
          <button type="button" data-library-move="-1">${uiText('上移', 'Move up')}</button>
          <button type="button" data-library-move="1">${uiText('下移', 'Move down')}</button>
        </div>
        <form class="author-library-classify" data-library-classify>
          <label>${uiText('主标签', 'Main tag')}<select name="library-category" required></select></label>
          <label>${uiText('子标签', 'Subtag')}<select name="library-subcategory"></select></label>
          <div class="author-library-actions">
            <button type="submit" data-library-save-classification>${uiText('保存归类', 'Save classification')}</button>
            <button type="button" data-library-reset-classification>${uiText('取消归类修改', 'Cancel changes')}</button>
          </div>
        </form>
      </section>
    </div>`;

  const find = <Element extends HTMLElement>(selector: string) => root.querySelector<Element>(selector)!;
  const list = find<HTMLUListElement>('[data-library-books]');
  const search = find<HTMLInputElement>('[data-library-search]');
  const count = find('[data-library-count]');
  const empty = find('[data-library-empty]');
  const classificationForm = find<HTMLFormElement>('[data-library-classify]');
  const category = find<HTMLSelectElement>('[name="library-category"]');
  const subcategory = find<HTMLSelectElement>('[name="library-subcategory"]');
  const tagForm = find<HTMLFormElement>('[data-library-add-tag]');
  const tagToggle = find<HTMLButtonElement>('[data-library-toggle-tags]');
  const tagType = find<HTMLSelectElement>('[name="library-tag-type"]');
  const tagParent = find<HTMLSelectElement>('[name="library-tag-parent"]');
  const tagName = find<HTMLInputElement>('[name="library-tag-name"]');
  const selectedBook = () => books.get(selected);
  const orderChanged = () => ids.some((id, index) => id !== baseline[index]);
  const classificationChanged = () => {
    const book = selectedBook();
    return !!book && (book.category !== category.value || book.subcategory !== subcategory.value);
  };
  const hasChanges = () => orderChanged() || classificationChanged() || Boolean(tagName.value.trim());

  function renderBooks() {
    const visible = filterItems(ids.map(id => books.get(id)!), 'all', search.value);
    list.innerHTML = visible.map((book) => {
      const classification = [book.category || uiText('未归类', 'Uncategorized'), book.subcategory].filter(Boolean).join(' / ');
      return `<li><button type="button" data-library-book="${esc(book.id)}" aria-pressed="${book.id === selected}">
        <strong>${esc(book.title)}</strong><small>${esc(classification)} · ${statusText(book)}</small>
      </button></li>`;
    }).join('');
    count.textContent = search.value.trim() ? uiText(`${visible.length} / ${ids.length} 本`, `${visible.length} of ${ids.length}`) :
      uiText(`共 ${ids.length} 本`, `${ids.length} books`);
    empty.hidden = visible.length > 0;
    if (!empty.hidden) empty.textContent = ids.length ? uiText('未找到匹配的书名。', 'No matching book titles.') : uiText('书架上还没有书籍。', 'The bookshelf is empty.');
  }

  function showTagForm(open: boolean) {
    tagForm.hidden = !open;
    tagToggle.setAttribute('aria-expanded', String(open));
    (open ? tagName : tagToggle).focus({ preventScroll: true });
  }

  function setSubcategories(value = '') {
    const children = categories.find((item) => item.name === category.value)?.children ?? [];
    subcategory.innerHTML = options(value && !children.includes(value) ? [...children, value] : children, uiText('无子标签', 'No subtag'));
    subcategory.value = value;
  }

  function setClassification(main: string, child: string) {
    const names = categories.map((item) => item.name);
    category.innerHTML = options(main && !names.includes(main) ? [...names, main] : names, uiText('请选择主标签', 'Select a main tag'));
    category.value = main;
    setSubcategories(child);
  }

  function showBook() {
    const book = selectedBook();
    find('#author-library-selected-title').textContent = book?.title ?? uiText('还没有书籍', 'No books yet');
    find('[data-library-book-status]').textContent = book ?
      statusText(book) + (book.hasDraft ? uiText(' · 有未发布修改', ' · Unpublished changes') : '') :
      uiText('新建书籍后可在这里归类和调整顺序。', 'Create a book to classify or reorder it here.');
    find('[data-library-book-actions]').hidden = !book;
    classificationForm.hidden = !book;
    setClassification(book?.category ?? '', book?.subcategory ?? '');
  }

  function setTagParent(value = '') {
    tagParent.innerHTML = options(categories.map((item) => item.name), uiText('请选择主标签', 'Select a main tag'));
    tagParent.value = value;
  }

  function refreshControls() {
    if (disposed) return;
    const moving = orderChanged();
    const classifying = classificationChanged();
    const position = ids.indexOf(selected);
    const addingChild = tagType.value === 'sub';
    const addingTag = Boolean(tagName.value.trim());
    const disable = (selector: string, condition: boolean) => {
      root.querySelectorAll<HTMLButtonElement>(selector).forEach((button) => { button.disabled = locked || condition; });
    };
    disable('[data-library-book]', classifying);
    disable('[data-library-new], [data-library-reload], [data-library-edit], [data-library-edit-guide]', false);
    disable('[data-library-move="-1"]', position < 1);
    disable('[data-library-move="1"]', position < 0 || position + 1 >= ids.length);
    disable('[data-library-save-order]', !moving);
    disable('[data-library-save-classification]', !classifying || !category.value);
    find('[data-library-reset-classification]').hidden = !classifying;
    disable('[data-library-reset-classification]', false);
    disable('[data-library-create-tag]', !addingTag || (addingChild && !tagParent.value));
    disable('[data-library-cancel-tag]', false);
    category.disabled = locked;
    subcategory.disabled = locked || !category.value || subcategory.options.length < 2;
    tagType.disabled = locked;
    tagParent.disabled = locked || !addingChild;
    tagParent.required = addingChild;
    tagName.disabled = locked;
    search.disabled = locked || !ids.length;
    find('[data-library-parent]').hidden = !addingChild;
    root.setAttribute('aria-busy', String(locked));
    actions.onDirty(hasChanges());
  }

  async function run(save: () => Promise<void>) {
    if (locked || disposed) return;
    const focused = root.ownerDocument.activeElement;
    locked = true;
    refreshControls();
    try {
      await save();
    } catch (error) {
      if (!disposed) actions.onError(error);
    } finally {
      locked = false;
      refreshControls();
      if (!disposed && focused instanceof root.ownerDocument.defaultView!.HTMLElement &&
          focused.isConnected && !focused.matches(':disabled') && root.ownerDocument.activeElement === root.ownerDocument.body) {
        focused.focus({ preventScroll: true });
      }
    }
  }

  function move(offset: number) {
    const at = ids.indexOf(selected);
    const to = at + offset;
    if (at < 0 || to < 0 || to >= ids.length) return;
    [ids[at], ids[to]] = [ids[to], ids[at]];
    renderBooks();
    refreshControls();
    actions.onMove(orderChanged());
  }

  function click(event: Event) {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>('button');
    if (!target || target.disabled || locked) return;
    if (target.dataset.libraryBook !== undefined) {
      if (target.dataset.libraryBook === selected || classificationChanged()) return;
      list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
      selected = target.dataset.libraryBook;
      target.setAttribute('aria-pressed', 'true');
      showBook();
      refreshControls();
    } else if (target.dataset.libraryMove) {
      move(Number(target.dataset.libraryMove));
      if (target.disabled) find<HTMLButtonElement>(target.dataset.libraryMove === '1' ? '[data-library-move="-1"]' : '[data-library-move="1"]').focus({ preventScroll: true });
    } else if (target.hasAttribute('data-library-save-order')) {
      void run(async () => {
        const saved = await actions.saveOrder([...ids], [...baseline]);
        if (disposed) return;
        baseline = [...saved];
        ids = [...baseline];
        renderBooks();
        await actions.onSaved?.('order');
      });
    } else if (target.hasAttribute('data-library-reset-classification')) {
      showBook();
      refreshControls();
      category.focus({ preventScroll: true });
    } else if (target.hasAttribute('data-library-edit') && selectedBook()) {
      actions.edit('resource-center', selected);
    } else if (target.hasAttribute('data-library-new')) {
      actions.edit('resource-center');
    } else if (target === tagToggle) {
      showTagForm(tagForm.hidden);
    } else if (target.hasAttribute('data-library-cancel-tag')) {
      tagForm.reset();
      showTagForm(false);
      refreshControls();
    } else if (target.hasAttribute('data-library-edit-guide') && data.guide) {
      actions.edit('resources', data.guide.id);
    } else if (target.hasAttribute('data-library-reload')) {
      actions.reload();
    }
  }

  function input(event: Event) {
    if (event.target === search) renderBooks();
    if (event.target === search || event.target === tagName) refreshControls();
  }

  function change(event: Event) {
    if (event.target === category) {
      const book = selectedBook();
      setSubcategories(book && category.value === book.category ? book.subcategory : '');
    }
    refreshControls();
  }

  function submit(event: Event) {
    event.preventDefault();
    const book = selectedBook();
    if (event.target === classificationForm && book && classificationChanged() && category.value) {
      const draft = { category: category.value, subcategory: subcategory.value };
      void run(async () => {
        const saved = await actions.saveClassification(book, draft);
        if (disposed) return;
        books.set(saved.id, saved);
        renderBooks();
        showBook();
        await actions.onSaved?.('classification');
      });
    }
    if (event.target === tagForm) {
      const name = tagName.value.trim();
      const tag: Tag = tagType.value === 'sub' ? { operation: 'add-subcategory', category: tagParent.value, name } :
        { operation: 'add-category', name };
      if (!name || (tag.operation === 'add-subcategory' && !tag.category)) return;
      void run(async () => {
        const saved = await actions.addTag(tag);
        if (disposed) return;
        categories = saved;
        setClassification(category.value, subcategory.value);
        setTagParent(tagParent.value);
        tagName.value = '';
        showTagForm(false);
        await actions.onSaved?.('tag');
      });
    }
  }

  renderBooks();
  showBook();
  setTagParent();
  refreshControls();
  root.addEventListener('click', click);
  root.addEventListener('input', input);
  root.addEventListener('change', change);
  root.addEventListener('submit', submit);
  return {
    isBusy: () => locked,
    hasChanges,
    dispose() {
      disposed = true;
      root.removeEventListener('click', click);
      root.removeEventListener('input', input);
      root.removeEventListener('change', change);
      root.removeEventListener('submit', submit);
    },
  };
}
