"use client";

import { useState } from "react";
import { Check, MessageSquare, Package, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ModelSelector } from "@/components/model/ModelSelector";
import { useSettingsStore } from "@/lib/client/settings-store";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

/** First visit: three short steps (what the app does, default model, optional first skill). No emoji. */
export function Onboarding() {
  const router = useRouter();
  const done = useSettingsStore((s) => s.onboardingDone);
  const setDone = useSettingsStore((s) => s.setOnboardingDone);
  const defaultModel = useSettingsStore((s) => s.defaultModel);
  const setDefaultModel = useSettingsStore((s) => s.setDefaultModel);
  const [step, setStep] = useState(0);

  const finish = () => {
    setDone(true);
    void fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ defaultModel }) }).catch(() => {});
  };

  return (
    <Dialog open={!done} onOpenChange={(o) => !o && finish()}>
      <DialogContent className="max-w-lg" hideClose>
        <DialogTitle className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-accent" strokeWidth={1.5} /> {step === 0 ? "Welcome to CodePilot" : step === 1 ? "Choose a default model" : "Bring your own skills"}
        </DialogTitle>
        {step === 0 && (
          <>
            <DialogDescription className="text-[15px]">A coding assistant that runs in your browser and talks to your own model router. Three things to know:</DialogDescription>
            <ul className="mt-5 flex flex-col gap-3 text-[14px] text-ink">
              <li className="flex gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-card border border-line bg-surface-subtle text-accent"><MessageSquare className="h-4 w-4" strokeWidth={1.5} /></span><span><strong className="font-medium">Chat</strong> streams answers with markdown and code. Attach files by dragging them onto the conversation.</span></li>
              <li className="flex gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-card border border-line bg-surface-subtle text-accent"><Package className="h-4 w-4" strokeWidth={1.5} /></span><span><strong className="font-medium">Skills</strong> are folders with a SKILL.md. Type / to invoke one, or upload a ZIP to install a new skill.</span></li>
              <li className="flex gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-card border border-line bg-surface-subtle text-accent"><Package className="h-4 w-4" strokeWidth={1.5} /></span><span><strong className="font-medium">Artifacts</strong> collect the files the assistant writes (HTML pages, scripts) so you can preview, edit and download them per chat.</span></li>
              <li className="flex gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-card border border-line bg-surface-subtle text-accent"><Check className="h-4 w-4" strokeWidth={1.5} /></span><span><strong className="font-medium">Everything stays local</strong>: conversations, files and skills live in SQLite and the data folder on this machine.</span></li>
            </ul>
            <div className="mt-6 flex justify-between">
              <Button variant="ghost" onClick={finish}>Skip</Button>
              <Button variant="primary" onClick={() => setStep(1)}>Next</Button>
            </div>
          </>
        )}
        {step === 1 && (
          <>
            <DialogDescription>Used for new chats. Each conversation remembers the model you last picked in it.</DialogDescription>
            <div className="mt-5 flex items-center justify-between gap-3 rounded-card border border-line bg-surface-subtle p-3">
              <span className="text-[14px] text-ink">Default model</span>
              <ModelSelector value={defaultModel} onChange={setDefaultModel} />
            </div>
            <p className="mt-2 text-[12.5px] text-ink-muted">Models marked Vision can see image attachments; Tools can save files directly into the artifacts panel.</p>
            <div className="mt-6 flex justify-between">
              <Button variant="ghost" onClick={() => setStep(0)}>Back</Button>
              <Button variant="primary" onClick={() => setStep(2)}>Next</Button>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <DialogDescription>Six skills are already installed (code review, explain, refactor, test, docs, debug). To add your own, open Skills and upload a ZIP that contains a SKILL.md.</DialogDescription>
            <div className={cn("mt-4 rounded-card border border-dashed border-line p-4 text-[13px] text-ink-muted")}>
              <p className="font-mono text-[12px] text-ink">my-skill/SKILL.md</p>
              <p className="mt-1">Frontmatter with name, displayName, description, category and icon, followed by the instructions the model should follow.</p>
            </div>
            <div className="mt-6 flex justify-between">
              <Button variant="ghost" onClick={() => setStep(1)}>Back</Button>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={finish}>Skip for now</Button>
                <Button variant="primary" onClick={() => { finish(); router.push("/skills"); }}>Open Skills</Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
