import React from "react";
import { Group } from "@/components/settings/SettingsUI";
import { useProgramsLinked } from "@/lib/phone/phoneLink";
import ProgramList from "@/plugins/phone/ProgramList";

/** Settings → Voice: the saved phone programs. Only inside the Android app. */
const PhoneProgramsSettings: React.FC = () => {
  if (!useProgramsLinked()) return null;
  return (
    <div id="set-phone-programs" className="scroll-mt-4">
      <Group title="Phone programs"><ProgramList /></Group>
    </div>
  );
};

export default PhoneProgramsSettings;
