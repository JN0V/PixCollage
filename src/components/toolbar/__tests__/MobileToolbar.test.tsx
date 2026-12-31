import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import i18n from '../../../i18n/config';
import { MobileToolbar } from '../MobileToolbar';

// The open toolbar is rendered the way PixCollage renders it on a phone in
// portrait, with nothing selected and the new composition action given, so
// that both the text button and the new composition button are shown.
// The language is set through the app's own i18next instance.
async function openToolbar(lang: 'en' | 'fr') {
  await i18n.changeLanguage(lang);
  const onAddText = vi.fn();
  const onNewComposition = vi.fn();
  render(
    <MobileToolbar
      isCollapsed={false}
      onToggleCollapse={vi.fn()}
      isLandscape={false}
      isCropping={false}
      selectedId={null}
      selectedElementType={null}
      selectedImageExists={false}
      hasElements={false}
      onAddImages={vi.fn()}
      onEditText={vi.fn()}
      onCrop={vi.fn()}
      onToggleFilters={vi.fn()}
      onAddText={onAddText}
      onAddEmoji={vi.fn()}
      onShowGridSelector={vi.fn()}
      gridMode="free"
      onExport={vi.fn()}
      onNewComposition={onNewComposition}
      onBringForward={vi.fn()}
      onSendBackward={vi.fn()}
      onDelete={vi.fn()}
      onApplyCrop={vi.fn()}
      onCancelCrop={vi.fn()}
    />,
  );
  return { onAddText, onNewComposition };
}

describe('MobileToolbar labels', () => {
  // English
  // Given the app in English, When I read the toolbar,
  // Then the two buttons read "Text" and "New".
  // Clauses:
  // - the app in English: changeLanguage('en') before rendering.
  // - the text button reads exactly "Text": getByText('Text') finds a label,
  //   and clicking its button calls onAddText, so the label sits on the
  //   add-text button, not elsewhere.
  // - the new composition button reads exactly "New": getByText('New'),
  //   and clicking its button calls onNewComposition.
  // - English in place of French: "Texte" and "Nouveau" are gone
  //   (queryByText null).
  // Cheapest wrong change: adding the English words beside the French
  // ones, or on another button; refused by the absence checks and by the
  // clicks reaching the right handler.
  it('reads Text and New on the two buttons in English', async () => {
    const { onAddText, onNewComposition } = await openToolbar('en');
    const text = screen.getByText('Text');
    const created = screen.getByText('New');
    expect(screen.queryByText('Texte')).toBeNull();
    expect(screen.queryByText('Nouveau')).toBeNull();
    fireEvent.click(text.closest('button')!);
    expect(onAddText).toHaveBeenCalledTimes(1);
    expect(onNewComposition).not.toHaveBeenCalled();
    fireEvent.click(created.closest('button')!);
    expect(onNewComposition).toHaveBeenCalledTimes(1);
    expect(onAddText).toHaveBeenCalledTimes(1);
  });

  // French
  // Given the app in French, When I read the toolbar,
  // Then they read "Texte" and "Nouveau", as today.
  // Clauses:
  // - the app in French: changeLanguage('fr') before rendering.
  // - the text button reads exactly "Texte", and its click calls onAddText.
  // - the new composition button reads exactly "Nouveau", and its click
  //   calls onNewComposition.
  // Passes today and must keep passing once the labels are translated:
  // a change that shows English words in French fails here.
  it('reads Texte and Nouveau on the two buttons in French', async () => {
    const { onAddText, onNewComposition } = await openToolbar('fr');
    const text = screen.getByText('Texte');
    const created = screen.getByText('Nouveau');
    fireEvent.click(text.closest('button')!);
    expect(onAddText).toHaveBeenCalledTimes(1);
    expect(onNewComposition).not.toHaveBeenCalled();
    fireEvent.click(created.closest('button')!);
    expect(onNewComposition).toHaveBeenCalledTimes(1);
    expect(onAddText).toHaveBeenCalledTimes(1);
  });
});
