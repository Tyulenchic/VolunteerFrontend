import { expect, it } from "vitest";
import type { ParticipationResponseDto } from "../types/event";
import { applyNote } from "./applyNote";

const participation = (over: Partial<ParticipationResponseDto>) => over as ParticipationResponseDto;

it("NEW-13: повторная подача при отклонённой заявке не говорит «Заявка подана»", () => {
  expect(applyNote(participation({ status: "Pending" }), "Заявка подана")).toEqual({ text: "Заявка подана", type: "success" });
  expect(applyNote(participation({ status: "Rejected" }), "Заявка подана").text).toBe("Организатор уже отклонил вашу заявку на это мероприятие.");
  expect(applyNote(participation({ status: "Rejected", adminComment: "Мест нет" }), "Заявка подана").text).toMatch(/: Мест нет$/);
});
