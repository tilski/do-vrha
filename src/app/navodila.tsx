import { ScrollView, Text, View } from "react-native";
import { router } from "expo-router";

import Gumb from "@/components/gumb";
import { razmik, skupniSlogi } from "@/theme";

const PRAVILA = [
  [
    "⏱️",
    "25 s za vsako kategorijo; čas začne teči 5 sekund po tem, ko vidiš vprašanje.",
  ],
  [
    "%",
    "Metri so odvisni od deleža igralcev z istim odgovorom – redek odgovor da več metrov.",
  ],
  ["↻", "Če odgovora ni na seznamu, poskusi znova, dokler teče čas."],
  ["⚡", "Hiter odgovor doda do 20 % metrov. Počasen ne izgubi ničesar."],
  ["🌫️", "Brez odgovora: megla, ostaneš na mestu."],
  ["🌍", "Vsak dan 4 kategorije o Sloveniji in 4 o svetu."],
  ["📅", "Vprašanja so vsak dan enaka za vse in se ne ponovijo. Nova pot ob polnoči."],
  ["🤖", "Igraj sam: rezultat, ki ga odigra AI pomočnik, ne pride na lestvico."],
];

// Zaslon s pravili igre
export default function NavodilaZaslon() {
  return (
    <ScrollView
      style={skupniSlogi.zaslon}
      contentContainerStyle={skupniSlogi.vsebina}
    >
      <View style={skupniSlogi.kartica}>
        {PRAVILA.map(([ikona, besedilo]) => (
          <View key={besedilo} style={{ flexDirection: "row", gap: razmik.s }}>
            <Text style={{ width: 26, fontSize: 16 }}>{ikona}</Text>
            <Text style={[skupniSlogi.besedilo, { flex: 1 }]}>{besedilo}</Text>
          </View>
        ))}
      </View>

      <Gumb naslov="Na pot" onPress={() => router.replace("/igra")} />
      <Gumb naslov="Zasebnost" varianta="obroba" onPress={() => router.push("/zasebnost")} />
    </ScrollView>
  );
}
