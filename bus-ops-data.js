(function (global) {
  "use strict";

  const PRETRIP_ITEMS = [
    { id: "pre-1", label: "Amber & red flashing warning lights + stop-arm tested" },
    { id: "pre-2", label: "Two-way dispatch radio & tablet GPS signal verified" },
    { id: "pre-3", label: "First-aid kit, EpiPen pouch, and fire extinguisher sealed" },
    { id: "pre-4", label: "Aisles clear, emergency exits unobstructed, belts/harnesses inspected" }
  ];

  const POSTTRIP_ITEMS = [
    { id: "post-1", label: "Walked aisle completely to rear emergency door" },
    { id: "post-2", label: "Checked under and between every seat row for sleeping students" },
    { id: "post-3", label: "Verified zero backpacks, coats, or personal items left behind" },
    { id: "post-4", label: "Activated rear Child-Check alarm / reset button" }
  ];

  const ROUTES = [
    {
      id: "route-14",
      name: "Route 14 — Oakridge Elementary",
      busNumber: "Bus #42",
      driver: "Marcus Holloway",
      assistant: "Elena Vance",
      schoolName: "Oakridge Elementary School",
      stopsAM: [
        { id: "r14-s1", name: "Maple Ave & 3rd St", time: "07:12", x: 52, y: 205 },
        { id: "r14-s2", name: "Cedar Park Apartments", time: "07:19", x: 132, y: 155 },
        { id: "r14-s3", name: "Willow Creek Library", time: "07:27", x: 220, y: 185 },
        { id: "r14-s4", name: "Birchwood & 9th Ave", time: "07:35", x: 300, y: 108 },
        { id: "r14-s5", name: "Oakridge Elementary Drop", time: "07:48", x: 372, y: 52, isSchool: true }
      ],
      stopsPM: [
        { id: "r14-s5", name: "Oakridge Elementary Loading", time: "15:10", x: 372, y: 52, isSchool: true },
        { id: "r14-s4", name: "Birchwood & 9th Ave", time: "15:22", x: 300, y: 108 },
        { id: "r14-s3", name: "Willow Creek Library", time: "15:30", x: 220, y: 185 },
        { id: "r14-s2", name: "Cedar Park Apartments", time: "15:38", x: 132, y: 155 },
        { id: "r14-s1", name: "Maple Ave & 3rd St", time: "15:46", x: 52, y: 205 }
      ],
      students: [
        {
          id: "stu-101",
          name: "Maya Lin",
          grade: "1st",
          stopId: "r14-s1",
          seat: "1A",
          prioritySeat: true,
          medicalNote: "Peanut allergy (EpiPen in front pouch)",
          guardianRequired: true,
          authorizedPickups: ["Mei Lin (Mother) • (555) 201-4418", "David Lin (Father) • (555) 201-4419"],
          notes: "Requires harness seat; sits behind driver."
        },
        {
          id: "stu-102",
          name: "Leo Brooks",
          grade: "3rd",
          stopId: "r14-s1",
          seat: "2A",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: false,
          authorizedPickups: ["Carla Brooks (Mother) • (555) 392-1180"],
          notes: "Carries cello on Tuesdays."
        },
        {
          id: "stu-103",
          name: "Sofia Alvarez",
          grade: "Kindergarten",
          stopId: "r14-s2",
          seat: "1B",
          prioritySeat: true,
          medicalNote: "Asthma inhaler in red backpack pocket",
          guardianRequired: true,
          authorizedPickups: ["Rosa Alvarez (Mother) • (555) 488-9021", "Mateo Alvarez (Brother, Grade 11)"],
          notes: "Must be handed directly to approved guardian at PM stop."
        },
        {
          id: "stu-104",
          name: "Noah Patel",
          grade: "4th",
          stopId: "r14-s2",
          seat: "3C",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: false,
          authorizedPickups: ["Priya Patel (Mother) • (555) 731-6620"],
          notes: ""
        },
        {
          id: "stu-105",
          name: "Chloe Nguyen",
          grade: "2nd",
          stopId: "r14-s2",
          seat: "2C",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: true,
          authorizedPickups: ["Trang Nguyen (Mother) • (555) 614-2009"],
          notes: "Walks home only with older sister Hannah."
        },
        {
          id: "stu-106",
          name: "Ethan Carter",
          grade: "5th",
          stopId: "r14-s3",
          seat: "4B",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: false,
          authorizedPickups: ["Greg Carter (Father) • (555) 890-3341"],
          notes: "Bus safety helper."
        },
        {
          id: "stu-107",
          name: "Amara Okafor",
          grade: "1st",
          stopId: "r14-s3",
          seat: "1C",
          prioritySeat: true,
          medicalNote: "Motion sickness — front row preferred",
          guardianRequired: true,
          authorizedPickups: ["Nadia Okafor (Mother) • (555) 542-7730", "Chidi Okafor (Father) • (555) 542-7731"],
          notes: "Front row window seat."
        },
        {
          id: "stu-108",
          name: "Lucas Meyer",
          grade: "3rd",
          stopId: "r14-s4",
          seat: "3A",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: false,
          authorizedPickups: ["Hannah Meyer (Mother) • (555) 219-8842"],
          notes: ""
        },
        {
          id: "stu-109",
          name: "Zoe Kim",
          grade: "4th",
          stopId: "r14-s4",
          seat: "4D",
          prioritySeat: false,
          medicalNote: "Bee sting sensitivity",
          guardianRequired: false,
          authorizedPickups: ["Minjun Kim (Father) • (555) 607-1129"],
          notes: ""
        }
      ]
    },
    {
      id: "route-22",
      name: "Route 22 — Maple Middle School",
      busNumber: "Bus #19",
      driver: "Sandra Kowalski",
      assistant: "Elena Vance",
      schoolName: "Maple Middle School",
      stopsAM: [
        { id: "r22-s1", name: "Riverbend Trailhead", time: "07:25", x: 58, y: 195 },
        { id: "r22-s2", name: "Pine & 14th Street", time: "07:34", x: 160, y: 120 },
        { id: "r22-s3", name: "Northgate Commons", time: "07:43", x: 268, y: 165 },
        { id: "r22-s4", name: "Maple Middle Campus", time: "07:55", x: 372, y: 65, isSchool: true }
      ],
      stopsPM: [
        { id: "r22-s4", name: "Maple Middle Bus Bay", time: "15:25", x: 372, y: 65, isSchool: true },
        { id: "r22-s3", name: "Northgate Commons", time: "15:36", x: 268, y: 165 },
        { id: "r22-s2", name: "Pine & 14th Street", time: "15:45", x: 160, y: 120 },
        { id: "r22-s1", name: "Riverbend Trailhead", time: "15:54", x: 58, y: 195 }
      ],
      students: [
        {
          id: "stu-201",
          name: "Jordan Hayes",
          grade: "6th",
          stopId: "r22-s1",
          seat: "2A",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: false,
          authorizedPickups: ["Tanya Hayes (Mother) • (555) 310-8821"],
          notes: ""
        },
        {
          id: "stu-202",
          name: "Aiden Morales",
          grade: "7th",
          stopId: "r22-s1",
          seat: "1A",
          prioritySeat: true,
          medicalNote: "Type 1 Diabetes — glucose tabs in bag",
          guardianRequired: false,
          authorizedPickups: ["Luis Morales (Father) • (555) 774-1903"],
          notes: "Allowed water/snack on bus if blood sugar dips."
        },
        {
          id: "stu-203",
          name: "Harper Davis",
          grade: "8th",
          stopId: "r22-s2",
          seat: "4A",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: false,
          authorizedPickups: ["Erin Davis (Mother) • (555) 905-4430"],
          notes: ""
        },
        {
          id: "stu-204",
          name: "Samir Hassan",
          grade: "6th",
          stopId: "r22-s2",
          seat: "3B",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: false,
          authorizedPickups: ["Tariq Hassan (Father) • (555) 443-9902"],
          notes: ""
        },
        {
          id: "stu-205",
          name: "Olivia Bennett",
          grade: "7th",
          stopId: "r22-s3",
          seat: "2D",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: false,
          authorizedPickups: ["Rachel Bennett (Mother) • (555) 218-7734"],
          notes: ""
        },
        {
          id: "stu-206",
          name: "Owen Murphy",
          grade: "8th",
          stopId: "r22-s3",
          seat: "5C",
          prioritySeat: false,
          medicalNote: "",
          guardianRequired: false,
          authorizedPickups: ["Kevin Murphy (Father) • (555) 665-1208"],
          notes: ""
        }
      ]
    }
  ];

  global.SCHOOL_BUS_DATA = {
    ROUTES,
    PRETRIP_ITEMS,
    POSTTRIP_ITEMS
  };
})(window);
