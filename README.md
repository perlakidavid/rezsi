# Rezsi – családi rezsi- és kiadáskövető (PWA)

Statikus webapp GitHub Pages-en. Az adat egy **privát** repóban van, kliensoldalon titkosítva
(AES-GCM, PBKDF2-SHA256 600 000 iteráció, közös jelszóból). A kód-repó nyilvános, de adatot nem tartalmaz.

## Beállítás (egyszer)

1. **Kód-repó:** hozz létre egy nyilvános `rezsi` repót, töltsd fel ennek a mappának a tartalmát
   (az `import/` mappa gitignore-olva van, az nem kerül fel).
   Settings → Pages → *Deploy from a branch* → `main` / root. Cím: `https://<felhasznalo>.github.io/rezsi/`
2. **Adat-repó:** hozz létre egy **privát** `rezsi-adat` repót (üresen, README-vel).
   Settings → Collaborators → a feleséged GitHub fiókja.
3. **Token (mindkettőtöknek külön):** GitHub → Settings → Developer settings → Fine-grained tokens → Generate:
   - Repository access: *Only select repositories* → `rezsi-adat`
   - Permissions: *Contents: Read and write* (semmi más)
   - Lejárat: akár 1 év; a lejárat előtt cseréld (Beállítások → Token cseréje).
   A tokent tedd az Apple Jelszavakba (közös csoport), pl. „Rezsi GitHub token”.
4. **Közös jelszó:** hosszú, egyedi jelmondat → Apple Jelszavak közös csoport, pl. „Rezsi app jelszó”.
   **Ha elveszik, az adat nem állítható helyre.**
5. **iPhone:** Safari → az app címe → Megosztás → *Főképernyőhöz adás*. Első indításkor:
   GitHub felhasználó, `rezsi-adat`, token, név, közös jelszó (az elsőnél kétszer – ez hozza létre az adatfájlt).

## Használat

- **Áttekintő:** az adott hónap esedékes tételei ingatlanonként; „Fizetve” gomb → összeg, dátum, ki fizette.
  A korábbi hónapok elmaradt tételei pirossal felül.
- **Szolgáltatók:** adatlap (számlaszám, közlemény, azonosítók másolás gombbal, portál link, „hol a jelszó”).
- **Kimutatás:** éves/havi összesítés ingatlanonként, kategóriánként, szolgáltatónként.
- **Ha velem történik valami:** szabad szöveges szakaszok + automatikus „hogyan kell fizetni” lista. Nyomtatható.
- **Beállítások:** ingatlanok, mentés/visszaállítás, jelszócsere, token csere, **Excel import / export**.

### Excel export
Beállítások → Excel export (vagy Kimutatás → ⬇ Excel). Egy .xlsx fájl három lappal: *Fizetések* (minden számla/fizetés,
szűrhető), *Havi összesítő* (évenként szolgáltatónként jan–dec + összesen), *Szolgáltatók* (adatlap). A fájl titkosítatlan.

### Takarítás (és más számlás szolgáltatás)
Új szolgáltató, kategória *Takarítás*, havonta, banki átutalás (kedvezményezett, számlaszám). Ha megjön a számla:
„+ Új számla” → Kifizetve pipa nélkül = nyitott számla az Áttekintőben; utalás után „Fizetve”. Havi több számla is lehet.

### Excel import (a régi követőfájlok)
Beállítások → Excel import → .xlsx kiválasztása (telefonon a Fájlok appból). Az importáló a fejlécsor alapján
felismeri a szolgáltató-blokkokat (egymás melletti oszlopcsoportok: név | időszak | számlaszám | összeg | befizetés dátuma),
évenkénti és egylapos elrendezést is, összevont cellákat, fejléc nélküli dátumoszlopot, blokkon belüli szolgáltatóváltást.
Előnézetben választható az ingatlan és hogy melyik meglévő szolgáltatóhoz kerüljenek a tételek; a gyanús dátumokat jelzi.
Újraimportálás nem duplikál. A fájl nem kerül fel sehova, csak a kiolvasott tételek (titkosítva).

Szinkron: rekordonként összefésül (újabb módosítás nyer), így offline rögzítés és két telefonról
egyidejű rögzítés sem vész el. Az állapot a jobb felső sarokban látszik.

## Fejlesztés

```sh
python -m http.server 8765      # majd http://127.0.0.1:8765/
node --test tests/*.test.mjs    # logika, szinkron (szimulált GitHub API), Excel import
python tests/fixtures/make_fixture.py   # kitalált teszt-Excel újragenerálása (openpyxl)
```

Új verzió kiadásakor emeld a `VERSION`-t az `sw.js`-ben (és az `APP_VERSION`-t az `app.js`-ben).

## Biztonsági megjegyzések

- Jelszó, PIN soha nem kerül az appba – csak hivatkozás az Apple Jelszavakra.
- A token a helyi gyorsítótárral együtt titkosítva tárolódik; az „itt maradjak belépve” egy nem-exportálható
  WebCrypto kulcsot tesz az eszköz IndexedDB-jébe.
- Szigorú CSP: csak saját szkript, hálózat csak `api.github.com` felé.
