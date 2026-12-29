"use client";

import { useEffect, useState, type FormEvent } from "react";
import { cancelSchoolMove, readStudentSchool, requestSchoolMove, type StudentSchool } from "@/lib/account-session";
import { accountCopy, accountWorkflowCopy } from "./account-copy";
import { FormFeedback, useAccountAction } from "./account-form";
import styles from "./sign-in.module.css";

export function StudentSchoolSettings({ english }: { english: boolean }) {
  const copy = english ? accountWorkflowCopy.en : accountWorkflowCopy.zh;
  const action = useAccountAction(english);
  const [student, setStudent] = useState<StudentSchool | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void readStudentSchool(controller.signal).then((value) => {
      if (!controller.signal.aborted) setStudent(value);
    }, () => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [attempt]);

  if (failed) return (
    <div className={styles.feedback}>
      <p role="alert" className={styles.error}>{copy.schoolUnavailable}</p>
      <button type="button" className={styles.textAction} onClick={() => {
        setFailed(false);
        setAttempt((previous) => previous + 1);
      }}>{(english ? accountCopy.en : accountCopy.zh).retry}</button>
    </div>
  );
  if (!student) return null;
  const { school, choices, pending } = student;
  const destination = choices.find(({ id }) => id === pending?.to);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || pending) return;
    void action.run(async (signal) => {
      const value = await requestSchoolMove(target === "leave" ? null : target, signal);
      if (signal.aborted) return;
      setStudent(value);
      setTarget("");
    });
  }

  function cancel() {
    void action.run(async (signal) => {
      const value = await cancelSchoolMove(signal);
      if (signal.aborted) return;
      setStudent(value);
      return copy.cancelledSchool;
    });
  }

  return (
    <section className={styles.school} aria-label={copy.school}>
      <dl className={styles.membership}>
        <div><dt>{copy.school}</dt><dd>{school.name}</dd></div>
      </dl>
      {pending ? (
        <>
          <p className={styles.message} role="status">
            {pending.to === null ? copy.leaveSchool : destination && `${copy.transferTo} ${destination.name}`}
            {(pending.to === null || destination) && " · "}{copy.pendingSchool}
          </p>
          <button className={styles.textAction} type="button" disabled={action.pending} onClick={cancel}>
            {action.pending ? copy.working : copy.cancelSchool}
          </button>
        </>
      ) : (
        <form className={styles.form} method="post" onSubmit={submit}>
          <label className={styles.field}>
            <span>{copy.changeSchool}</span>
            <select className={styles.input} value={target} required disabled={action.pending}
              onChange={(event) => { action.clearFeedback(); setTarget(event.target.value); }}>
              <option value="" disabled>{copy.selectSchool}</option>
              {choices.filter(({ id }) => id !== school.id).map(({ id, name }) => (
                <option key={id} value={id}>{name}</option>
              ))}
              <option value="leave">{copy.leaveSchool}</option>
            </select>
          </label>
          {target && (
            <button className={styles.submit} type="submit" disabled={action.pending} aria-busy={action.pending}>
              {action.pending ? copy.working : copy.submitSchool}
            </button>
          )}
        </form>
      )}
      <FormFeedback feedback={action.feedback} />
    </section>
  );
}
