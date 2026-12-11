import React from 'react';
import { StudioProject } from '../utils/studioEngine';
import { DirectorChatPane } from './DirectorChatPane';
import { StudioModal } from './StudioModal';

interface DirectorDrawerProps {
  open: boolean;
  project: StudioProject | null;
  sendingChat: boolean;
  chatError: string | null;
  draftOverride: string | null;
  onClose: () => void;
  onConsumeDraftOverride: () => void;
  onSendMessage: (message: string) => Promise<void>;
}

export const DirectorDrawer: React.FC<DirectorDrawerProps> = ({
  open,
  project,
  sendingChat,
  chatError,
  draftOverride,
  onClose,
  onConsumeDraftOverride,
  onSendMessage,
}) => {
  return (
    <StudioModal
      open={open}
      onClose={onClose}
      mode="drawer"
      side="responsive-director"
      size="md"
      frameless
      topBloom
      rawBody
      impastoThickness="medium"
      impastoClassName="opacity-[0.86]"
      ariaLabel="Yaratıcı Yönetmen Botu"
      testId="director-slide-drawer"
      panelClassName="max-w-md"
    >
      <div className="relative z-10 h-full">
        <DirectorChatPane
          project={project}
          sendingChat={sendingChat}
          chatError={chatError}
          draftOverride={draftOverride}
          variant="drawer"
          onClose={onClose}
          onConsumeDraftOverride={onConsumeDraftOverride}
          onSendMessage={onSendMessage}
        />
      </div>
    </StudioModal>
  );
};
