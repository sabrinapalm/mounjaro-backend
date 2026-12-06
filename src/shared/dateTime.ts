import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";

dayjs.extend(utc);

export const parseUtcDateTime = (dateTime: string) => {
  const parsedDateTime = dayjs.utc(dateTime);
  return parsedDateTime.isValid() ? parsedDateTime : null;
};

export const getDateTimeTimestamp = (dateTime: string) => {
  const parsedDateTime = dayjs.utc(dateTime);
  return parsedDateTime.isValid() ? parsedDateTime.valueOf() : 0;
};
