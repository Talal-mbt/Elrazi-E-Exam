import { useEffect, useState } from "react";
import { appRouteHash, resolveAppRoute } from "../lib/route-map";
import { Logo, PreviewNotice, Status } from "./PreviewPrimitives";

export default function StudentPortalPreview({onAdmin,onStartExam}
