"use client";

import { useEffect, useState, type ReactNode } from "react";
import { accountCopy, accountWorkflowCopy } from "@/components/account/account-copy";
import { AccountRequestError, readRegistrationSchool } from "@/lib/account-session";
import styles from "./account-page.module.css";

export function SchoolRegistration({ code, english, children }: {
  code: string | null; english: boolean; children: ReactNode;
}) {
  const copy = english ? accountWorkflowCopy.en : accountWorkflowCopy.zh;
  const [name, setName] = useState("");
  const [status, setStatus] = useState<"checking" | "invalid" | "unavailable">(code ? "checking" : "invalid");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!code) return;
    const controller = new AbortController();
    void readRegistrationSchool(code, controller.signal).then((school) => {
      if (!controller.signal.aborted) setName(school);
    }, (error) => {
      if (!controller.signal.aborted)
        setStatus(error instanceof AccountRequestError && error.code === "invalidDetails" ? "invalid" : "unavailable");
    });
    return () => controller.abort();
  }, [code, attempt]);

  return (
    <div className={styles.layout}>
      <section className={styles.overview} aria-labelledby="site-heading">
        <h2 id="site-heading" className={styles.siteTitle}>
          {name || copy.schoolRegistration}
          <span className={styles.schoolAccent}>{copy.studentEntry}</span>
        </h2>
        {name && <p className={styles.siteIntro}>{copy.schoolNotice}</p>}
      </section>
      {name ? children : (
        <div className={styles.panel} role={status === "checking" ? "status" : "alert"}>
          <h1 id="account-heading" className={styles.title}>
            {status === "checking" ? copy.checkingSchool : status === "invalid" ? copy.invalidSchool : copy.schoolUnavailable}
          </h1>
          {status === "invalid" && <p className={styles.intro}>{copy.newSchoolLink}</p>}
          {status === "unavailable" && (
            <button className={styles.back} type="button" onClick={() => {
              setStatus("checking");
              setAttempt((previous) => previous + 1);
            }}>{(english ? accountCopy.en : accountCopy.zh).retry}</button>
          )}
        </div>
      )}
    </div>
  );
}
