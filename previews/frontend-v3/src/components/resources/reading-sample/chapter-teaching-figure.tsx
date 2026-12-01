import styles from "./chapter-teaching-figure.module.css";

const tracks = [
  {
    name: "解除与报酬",
    steps: ["确认通知与劳动关系", "整理工资和合同材料", "核对争议事项"],
  },
  {
    name: "伤害与工伤",
    steps: ["先就医救治", "保留就诊和事故材料", "核对工伤认定手续"],
  },
] as const;

export default function ChapterTeachingFigure() {
  return (
    <figure
      aria-label="两类劳动事项的材料整理"
      className={styles.figure}
      data-teaching-figure="CH-13-F01"
    >
      <p className={styles.title}>两类事项可以并行整理</p>
      <div className={styles.tracks}>
        {tracks.map(({ name, steps }) => (
          <section aria-label={name} className={styles.track} key={name}>
            <p className={styles.trackName}>{name}</p>
            <ol className={styles.steps}>
              {steps.map((step) => (
                <li className={styles.step} key={step}>
                  {step}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <figcaption className={styles.caption}>
        同一件事可能涉及两条线。把通知、合同和工资记录归一组，把就诊和事故材料归另一组。
      </figcaption>
    </figure>
  );
}
