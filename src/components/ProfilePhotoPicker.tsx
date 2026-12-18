import { useCallback, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { validateProfileImageFile } from '../lib/utils';
import { ImageCropModal } from './ImageCropModal';
import { PlayerAvatar } from './PlayerAvatar';

interface ProfilePhotoPickerProps {
  name: string;
  photoUrl: string | null;
  processing: boolean;
  error: string | null;
  onProcessingChange: (processing: boolean) => void;
  onChange: (nextPhotoUrl: string | null) => void;
  onError: (message: string | null) => void;
}

export function ProfilePhotoPicker({
  name,
  photoUrl,
  processing,
  error,
  onProcessingChange,
  onChange,
  onError,
}: ProfilePhotoPickerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onError(null);
    const validationError = validateProfileImageFile(file);
    if (validationError) {
      onError(validationError);
      return;
    }
    setPendingFile(file);
  };

  const handleCancelCrop = useCallback(() => {
    setPendingFile(null);
    onProcessingChange(false);
  }, [onProcessingChange]);

  const handleConfirmCrop = useCallback(
    (croppedDataUrl: string) => {
      onProcessingChange(true);
      onChange(croppedDataUrl);
      setPendingFile(null);
      onProcessingChange(false);
    },
    [onChange, onProcessingChange],
  );

  const handleCropError = useCallback(
    (message: string) => {
      onError(message);
    },
    [onError],
  );

  return (
    <div>
      <div className="flex items-center gap-4">
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={processing}
            aria-label={photoUrl ? 'Change profile photo' : 'Upload optional profile photo'}
            className="relative rounded-full focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold block"
          >
            <PlayerAvatar name={name || '27'} photoUrl={photoUrl} size="xl" />
            <span className="absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full bg-gold text-gold-ink border-2 border-surface flex items-center justify-center">
              {processing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="sr-only"
          />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">Profile photo</p>
          <p className="text-xs text-ink-subtle mt-0.5 mb-2">
            Optional · Crop and zoom to fit
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={processing}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-surface-muted border border-line-strong text-xs font-medium text-ink hover:border-gold/60 transition-colors whitespace-nowrap"
            >
              {photoUrl ? 'Change photo' : 'Add photo'}
            </button>
            {photoUrl && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  onError(null);
                }}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-rose-accent transition-colors inline-flex items-center gap-1 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Remove</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-3 text-xs text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3 py-2"
        >
          {error}
        </p>
      )}

      <ImageCropModal
        file={pendingFile}
        onCancel={handleCancelCrop}
        onConfirm={handleConfirmCrop}
        onError={handleCropError}
      />
    </div>
  );
}
