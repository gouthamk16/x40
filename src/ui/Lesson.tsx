import * as state from "../app/state";
import { LESSONS, nextLesson, skipLessons, type LessonStep } from "../input/hands/lesson";
import { HandPicture } from "./HandPicture";

const PICTURE: Record<LessonStep, () => preact.JSX.Element> = {
  pick: () => <span class="figure tap"><HandPicture shape="pinch" /></span>,
  turn: () => <span class="figure drag"><HandPicture shape="pinch" /></span>,
  zoom: () => <span class="figure two"><HandPicture shape="pinch" flip /><HandPicture shape="pinch" /></span>,
};

/** Three short tips. Each goes away once the person has done it. */
export function Lesson() {
  const at = state.lesson.value, lesson = at === null ? null : LESSONS[at];
  if (!lesson) return null;
  const Picture = PICTURE[lesson.step];
  return (
    <section class="lesson" data-surface role="status">
      <Picture />
      <div><h2>{lesson.title}</h2><p>{lesson.text}</p></div>
      <div class="actions"><span>{at! + 1} of {LESSONS.length}</span><button type="button" data-hand onClick={nextLesson}>Next</button><button type="button" data-hand onClick={skipLessons}>Skip</button></div>
    </section>
  );
}
